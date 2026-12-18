"""Local CPU sidecar for fast-index.cjs. No model or package downloads.

One JSON line of unpadded WordPiece rows in, one base64 line of little-endian
float32 CLS rows out. The Node caller validates, normalizes and stores rows.
"""
import base64
import ctypes as c
import json
import os
from pathlib import Path
import sys

import numpy as np

MODEL = Path(__file__).resolve().parent.parent / "dist" / "vendor" / "encoder.onnx"


def native_windows(threads):
    # The Windows system image ships ONNX Runtime. Use only the first
    # version of the public, append-only OrtApi function table. The slot
    # numbers below are zero-based indices in onnxruntime_c_api.h.
    # Run in an isolated process. The caller tests this runtime against the
    # bundled WASM engine before allowing any rows into the database.
    if sys.platform != "win32" or c.sizeof(c.c_void_p) != 8:
        raise RuntimeError("Windows runtime unavailable")
    dll = c.WinDLL("onnxruntime.dll", winmode=0x800)  # LOAD_LIBRARY_SEARCH_SYSTEM32
    ptr, integer, size, string = c.c_void_p, c.c_int32, c.c_size_t, c.c_char_p
    dll.OrtGetApiBase.restype = c.POINTER(ptr)
    get_api = c.WINFUNCTYPE(c.POINTER(ptr), c.c_uint32)(dll.OrtGetApiBase()[0])
    api = get_api(1)

    def bind(slot, result, *args):
        return c.WINFUNCTYPE(result, *args)(api[slot])

    release_status = bind(93, None, ptr)
    release_value = bind(96, None, ptr)

    def check(status):
        if status:
            release_status(status)
            raise RuntimeError("Native inference failed")

    env, options, session, cpu = ptr(), ptr(), ptr(), ptr()
    check(bind(3, ptr, integer, string, ptr)(3, b"clearleaf", c.byref(env)))  # CreateEnv
    check(bind(6, ptr, ptr)(env))  # DisableTelemetryEvents
    check(bind(10, ptr, ptr)(c.byref(options)))  # CreateSessionOptions
    check(bind(24, ptr, ptr, integer)(options, threads))  # IntraOpNumThreads
    check(bind(25, ptr, ptr, integer)(options, 1))  # InterOpNumThreads
    check(bind(23, ptr, ptr, integer)(options, 99))  # ORT_ENABLE_ALL
    check(bind(7, ptr, ptr, c.c_wchar_p, ptr, ptr)(env, str(MODEL), options, c.byref(session)))
    check(bind(69, ptr, integer, integer, ptr)(1, 0, c.byref(cpu)))  # CreateCpuMemoryInfo
    make_tensor = bind(49, ptr, ptr, ptr, size, ptr, size, integer, ptr)
    run = bind(9, ptr, ptr, ptr, ptr, ptr, size, ptr, size, ptr)
    inputs = (string * 3)(b"input_ids", b"attention_mask", b"token_type_ids")
    outputs = (string * 1)(b"last_hidden_state")

    def compute(ids, mask, types):
        n, width = ids.shape
        # Binding the output to our own array also verifies its shape and type.
        arrays = [ids, mask, types, np.empty((n, width, 384), np.float32)]
        values = (ptr * 4)()
        try:
            for i, x in enumerate(arrays):
                tensor = ptr()
                shape = (c.c_int64 * x.ndim)(*x.shape)
                dtype = 1 if i == 3 else 7  # ONNX FLOAT or INT64
                check(make_tensor(cpu, x.ctypes.data, x.nbytes, shape, x.ndim, dtype, c.byref(tensor)))
                values[i] = tensor
            check(run(session, None, inputs, values, 3, outputs, 1, c.byref(values, 3 * c.sizeof(ptr))))
            return arrays[-1][:, 0, :].copy()
        finally:
            for value in values:
                if value:
                    release_value(value)

    # Keep the library and session environment alive until stdin closes.
    compute.handles = (dll, env, options, cpu, session)
    return compute


def runtime(threads):
    try:
        import onnxruntime as ort
    except ImportError:
        return native_windows(threads)
    ort.disable_telemetry_events()
    options = ort.SessionOptions()
    options.intra_op_num_threads = threads
    options.inter_op_num_threads = 1
    session = ort.InferenceSession(str(MODEL), sess_options=options, providers=["CPUExecutionProvider"])

    def compute(ids, mask, types):
        feed = {"input_ids": ids, "attention_mask": mask, "token_type_ids": types}
        return session.run(["last_hidden_state"], feed)[0][:, 0, :]
    return compute


def main():
    compute = runtime(int(sys.argv[1]))
    for line in sys.stdin.buffer:
        batch = json.loads(line)
        if not 1 <= len(batch) <= 64 or any(not 2 <= len(row) <= 256 for row in batch):
            raise ValueError("Invalid input shape")
        ids = np.zeros((len(batch), max(map(len, batch))), np.int64)
        mask = np.zeros_like(ids)
        for i, row in enumerate(batch):
            ids[i, :len(row)] = row
            mask[i, :len(row)] = 1
        result = compute(ids, mask, np.zeros_like(ids))
        if result.shape != (len(batch), 384) or not np.isfinite(result).all():
            raise ValueError("Invalid output shape or values")
        sys.stdout.buffer.write(base64.b64encode(result.astype("<f4", copy=False).tobytes()) + b"\n")
        sys.stdout.buffer.flush()


if __name__ == "__main__":
    main()
