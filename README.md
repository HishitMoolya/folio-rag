# Folio · Local document chat

[Open Folio](https://folio-rag-six.vercel.app/). Ask questions about up to six files in a browser. Click any citation to open a searchable text preview with the matching lines highlighted. One [Qwen2.5-0.5B-Instruct](https://huggingface.co/onnx-community/Qwen2.5-0.5B-Instruct) checkpoint runs on your device. No account, API key or application server required. Extracted text, model notes, vectors and chats are saved in the current browser profile.

## Reusable reasoning model

[Open the Developers playground](https://folio-rag-six.vercel.app/developers/) · [Model card and weights](https://huggingface.co/hishitm/folio-reasoner-v1) · [SDK and training code](developers/README.md)

Folio Reasoner v1 is a small local model for choosing arithmetic operations and scoring rule-based conclusions. Folio calls it for supported questions with clear labelled operands or explicit logical implications. It links each input to the underlying document. For other questions the Qwen document pipeline remains available. The two components have different roles. This model does not replace a general-purpose LLM.

The model uses 1,251 filtered examples from three public Hugging Face datasets plus 860 synthetic examples. Held-out operator accuracy was 164/205 on the SVAMP subset and 31/74 on the GSM8K subset. The proof classifier matched 153/177 RuleTaker labels. These are individual task scores. See the model card for coverage and limitations.

Run `node developers/test.cjs` to exercise the published weights, arithmetic, rules and graph operations. Try a document containing `January: $80` and `February: $100` on separate lines, then ask “What is the percentage change from January to February?”

## Run locally

Use a recent desktop Chrome or Edge. From the project directory, run

```sh
python -m http.server 8080 --bind 127.0.0.1
```

Open [localhost:8080](http://localhost:8080). On Windows you can use `py` instead of `python`. Serve the files over HTTP so the browser can start the AI worker.

1. Select **Try a sample**, use **+**, or drop files onto the chat. Click a file to preview its extracted lines.
2. Send just the file or add a question. The first run downloads several hundred MB of model weights. Folio tries WebGPU first and can use CPU inference. Processing every section can take minutes or longer for large files. Press Stop to interrupt reading. The attachment stays available for a retry while the page is open.
3. Ask “What is the approved budget?” with the sample. Open the citation to check the amount. Try “hello” followed by “what is it about?” or ask “Check for errors”. A greeting alone does not create a session.
4. Add files with a follow-up question. Reopen a conversation from **Recent chats** even after refreshing the page. This restores the original extracted lines, reading notes, vectors and citations without another upload. Starting a separate chat creates a separate index.

## Deploy to GitHub Pages

In [Pages settings](https://github.com/hishitm/folio-rag/settings/pages), choose **Deploy from a branch**, select **main** and **/ (root)** and click **Save**. Wait for the Pages build to finish. GitHub will display the deployed address. No build step, secrets or environment variables are needed. See the [GitHub Pages guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

## How answers are built

1. `reader.js` extracts text locally. It omits blank lines, normalizes whitespace and splits long lines at 700 characters. `vectors.js` groups text into passages of up to five extracted lines and 390 characters. `dialogue.js` sends consecutive groups of passages to the same Qwen model for type and topic analysis, with a coverage check before proceeding. Unreliable section notes are discarded. The outline links to representative passages.
2. `model.js` runs one quantized language model in a worker. For semantic search, it asks Qwen for a topic keyword and captures the first token scores. It discounts generic responses using an empty prompt, compresses the features into 2,048 dimensions with signed hashing and normalizes them. This experimental representation lets reading, retrieval and generation share the same weights. It has not been benchmarked against dedicated embedding models.
3. `storage.js` uses IndexedDB. Folio saves a checkpoint with the complete document index before answering, then saves the conversation after each turn. Storage failure triggers a warning and the session continues in memory. When a saved chat opens, Folio restores its vectors and rebuilds a per-line keyword index. Questions use cosine similarity, section topics and line-level term ranking. Short files can fit in the answer context in full. Longer files use selected passages. Reading or indexing failure blocks a new session and allows a retry.
4. `reason.js` checks all extracted lines for recognizable issues. Ask **Check for errors** for invalid calendar dates, reversed periods, conflicting fields, missing values and mismatched simple totals. Findings link to the values used. Timeline queries merge overlapping periods and exclude gaps. Averages, sums and pairwise differences are calculated for simple, consistently labelled data. Inspect the listed inputs to verify scope.
5. For other questions, [Qwen2.5-0.5B-Instruct](https://huggingface.co/onnx-community/Qwen2.5-0.5B-Instruct) uses the estimated document type, previous question and up to nine selected passages to produce an answer through [Transformers.js](https://huggingface.co/docs/transformers.js/en/guides/dtypes). Citations must have valid source IDs or an unambiguous matching quote. Numeric literals and overlapping terms are checked against each claim’s cited passages. These checks are heuristics and cannot establish that a passage logically implies a claim. Unverifiable output is retried or flagged. Open **View supporting passages** to audit the selection.

## Try the checks

Save these lines as a text file, attach it and ask “Check for errors” or “What is the sum of the expenses?”

```text
Project brief
Travel: $120
Equipment: $80
Total: $250
Deadline: 2026-02-30
Deadline: 2026-04-05
```

The two items add to $200. The stated total differs by $50, February 30 is invalid and two deadlines need reconciliation. A discrepancy is a prompt to verify the source. There could be unlisted charges or revised dates.

## Formats and limits

| Format | Citation location | Notes |
| --- | --- | --- |
| PDF | Page and extracted line | Uses [PDF.js](https://mozilla.github.io/pdf.js/). Scans require OCR first. Multi-column order may vary. |
| DOCX, ODT | Extracted line | Paragraphs and text in tables. Word page breaks depend on layout. |
| PPTX, ODP | Slide and extracted line | Text in slide shapes. Speaker notes and images are excluded. |
| XLSX, ODS | Sheet and extracted line | XLSX also includes row and cell references. Values can appear in raw format. Formulas are not recalculated. |
| DOC, PPT | Extracted line | Best-effort legacy binary parsing via CFB. May expose old revisions, notes or duplicates. Convert to DOCX or PPTX for dependable order. |
| TXT, MD, CSV, TSV, JSON, XML, YAML, LOG, TEX, SRT, VTT | Extracted line | Decoded as plain text. |

Limits per file are 25 MB, 40,000 extracted lines, 3 million characters and 600 PDF pages. Office XML has additional decompression limits. Password-protected documents are unsupported. Formatting, graphics and scanned text are not reconstructed. Citation numbers count nonempty extracted lines across each file, not visual lines in the original layout.

## Privacy and accuracy

Use the trash icon to delete a chat with its documents or **Help & privacy → Clear all saved chats and documents** to clear the local databases. Model weights are cached separately. Anyone with access to the same browser profile may be able to read saved documents. Browser storage can be cleared or evicted. Keep your original files. Avoid shared browsers for sensitive material.

There is no document upload endpoint, analytics or remote chat database. The app fetches PDF.js and Transformers.js from jsDelivr, CFB from esm.sh, and model assets from Hugging Face and its delivery hosts as needed. It does not send questions or document text to a remote inference service. For an isolated environment, vendor and audit dependencies first. Never commit private files.

Retrieval and generation work best with English. The full text is indexed, but the small local model sees selected passages. Summaries can miss details, and the type classifier can be wrong. Automatic checks cover common structured patterns, not arbitrary reasoning, grammar or external fact verification. Dates assume inclusive calendar months. Year-only spans use the difference between the years. Ambiguous layouts, separate tables and complex accounts require manual review. Even a valid source number cannot guarantee that a generated claim is supported. Verify important statements using the highlighted text. Treat untrusted documents as potential prompt injection sources.

## Test

Run `node tests/core.cjs` with Node 22 for the dependency-free core checks. For the browser suite, start the local server above, then in another terminal run

```sh
python tests/fixtures.py
npm install --no-save --ignore-scripts playwright@1.56.1
npx playwright install chromium --only-shell
node tests/browser.cjs
```

The browser suite stubs generation to test document extraction, mobile layout, section coverage, citation highlighting, persistence, deletion and interrupted reads. PDF.js and other runtime modules require internet access. Run `node tests/inference.cjs` with the server active for a separate Chromium test that downloads Qwen and exercises the actual CPU pipeline, including semantic retrieval, cited answers, document overviews and saved chats.
