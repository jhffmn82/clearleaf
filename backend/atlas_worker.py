"""One private ThreadAtlas kernel per snapshot. Credentials never cross this pipe."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile

from threadatlas import ingestor as ta


def exchange(kind, **values):
    print(json.dumps(dict(op=kind, **values), ensure_ascii=True, allow_nan=False), flush=True)
    answer = json.loads(sys.stdin.readline())
    if "result" not in answer:
        raise RuntimeError("transport")
    return answer["result"]


class BGE:
    def embed(self, texts, **_):
        return exchange("embed", texts=texts)


def document(package_id, sources):
    text = "\n\n".join(row["body"] for row in sources)
    units, pieces, start = [], [], 0
    for position, row in enumerate(sources, 1):
        end = start + len(row["body"])
        uid = f"{package_id}:u{position}"
        day = row.get("date") or None
        shared = dict(doc_id=package_id, unit_id=uid, start=start, end=end,
                      kind="body", occurred_at=day)
        units.append(dict(shared, position=position, source=row["source"], version=row["version"],
                          digest=row["digest"], label=f"Note {position} · {day or 'undated'}"))
        pieces.append(dict(shared, position=position, author=None))
        start = end + 2
    return dict(doc_id=package_id, title="Clinical record", author=None, source_class="FHIR",
                source_uri=f"fhir/{package_id}.txt", loader="clearleaf-fhir-1",
                sha256=hashlib.sha256(text.encode()).hexdigest(), flags=[],
                occurred_at=None, ingested_at=ta.datetime.now(ta.timezone.utc).isoformat(),
                text=text, units=units, pieces=pieces)


def configure(directory):
    ta.OUT = Path(directory)
    ta.LOG = ta.OUT / "ingest.log"
    ta.HISTORIES = ta.OUT / "histories"
    ta.WATCH = False
    ta.EMBEDDER = BGE()
    ta.CALLS.clear()
    # Use the notebook's JSON decoder, validation and one corrective retry.
    # The model transport and request cache are provided by the parent process.
    original = ta.generate
    active = {}

    def call(_url, payload, model, stage, ctx, _size):
        text = payload["messages"][0]["content"]
        raw = exchange("model", stage=stage, tier=model, prompt=text, schema=active["schema"],
                       unit=ctx.get("unit"), attempt=active["attempt"])
        active["attempt"] += 1
        ta.CALLS.append({"stage": stage, "model": model, "cost": 0, **ctx})
        return {"choices": [{"message": {"content": raw}}]}

    def read(prompt, schema, stage, model=ta.LUNA, effort="low", ctx=None):
        active.update(schema=schema, attempt=1)
        result = original(prompt, schema, stage, model, effort, ctx)
        # A missing support response must never be treated as a clean check.
        if result is None:
            raise ta.SchemaError("invalid model response")
        exchange("accepted")
        return result

    ta.call = call
    ta.generate = read


def main():
    data = json.loads(sys.stdin.readline())
    package_id = data["packageId"]
    if len(package_id) != 64 or any(c not in "0123456789abcdef" for c in package_id):
        raise ValueError("package")
    doc = document(package_id, data["sources"])
    with tempfile.TemporaryDirectory(prefix="clearleaf-atlas-") as directory:
        configure(directory)
        path, *_ = ta.ingest(doc)
        rows = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]
    print(json.dumps({"op": "complete", "rows": rows}, ensure_ascii=True), flush=True)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        # Do not emit prompts, excerpts, provider messages or exception arguments.
        import traceback
        fault = traceback.extract_tb(exc.__traceback__)[-1]
        print(json.dumps({"op": "error", "type": type(exc).__name__,
                          "function": fault.name, "line": fault.lineno}), flush=True)
        sys.exit(1)

