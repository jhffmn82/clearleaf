# Local question and passage reranker

`reranker.onnx` is an unmodified copy of [Xenova’s quantized ONNX export](https://huggingface.co/Xenova/ms-marco-MiniLM-L-6-v2/blob/a09144355adeed5f58c8ed011d209bf8ee5a1fec/onnx/model_quantized.onnx) of [Sentence Transformers’ MS MARCO MiniLM-L6-v2 cross-encoder](https://huggingface.co/cross-encoder/ms-marco-MiniLM-L6-v2). The original model is distributed under the [Apache License 2.0](RERANKER-LICENSE.txt). The exported file was renamed for Clearleaf.

| Asset | Verification |
| --- | --- |
| Quantized weights | 23,143,499 bytes |
| SHA-256 | `e9d8ebf845c413e981c175bfe49a3bfa9b3dcce2a3ba54875ee5df5a58639fbe` |
| [Shared WordPiece vocabulary](https://huggingface.co/Xenova/ms-marco-MiniLM-L-6-v2/blob/a09144355adeed5f58c8ed011d209bf8ee5a1fec/vocab.txt) | Git blob `fb140275c155a9c7c5a3b3e0e77a9e839594a938` matches the bundled `vocab.txt` |
| Runtime | [ONNX Runtime Web](ORT-LICENSE.txt) using the bundled WebAssembly files |

The app scores each question and excerpt together on the device. It reads at most 96 question tokens and uses the rest of a 256-token input for the excerpt and three special tokens. Text beyond this limit does not affect the score. Scores are relevance logits for ordering candidates within a question. They carry no measure of medical certainty.
