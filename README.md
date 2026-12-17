# Folio · Local document chat

Ask questions about up to six files in a browser. Click any citation to open a searchable text preview with the matching lines highlighted. Files and chats live in memory until you reload the page. No API key or application server is required.

## Run locally

Use a recent desktop Chrome or Edge. From the project directory, run

```sh
python -m http.server 8080 --bind 127.0.0.1
```

Open [localhost:8080](http://localhost:8080). On Windows you can use `py` instead of `python`. Serve the files over HTTP so the browser can start the AI worker.

1. Select **Try a sample**, use **+**, or drop files onto the chat. Click a file to preview its extracted lines.
2. Select **Quick answers → Local AI** for generated answers. The first AI query downloads a quantized model of several hundred MB and uses WebGPU when available, with a slower CPU path for browsers without a GPU adapter. Quick answers is the default and displays verbatim passages without that download.
3. Press the arrow with the question blank to start reading, or ask a question immediately. The arrow stays disabled until at least one file has readable text. Try “What is the approved budget?” with the sample.
4. Click a citation to inspect the source. Add more documents with a follow-up question, or start a new chat to change the source set.

## Deploy to GitHub Pages

In [Pages settings](https://github.com/hishitm/folio-rag/settings/pages), choose **Deploy from a branch**, select **main** and **/ (root)** and click **Save**. Wait for the Pages build to finish. GitHub will display the deployed address. No build step, secrets or environment variables are needed. See the [GitHub Pages guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

## How retrieval works

- `reader.js` reads local bytes. It groups PDF text runs by vertical position, reads Office XML from a bounded ZIP reader and extracts text from legacy Office streams. Blank lines are omitted. Whitespace is normalized and long lines split at 700 characters.
- `rag.js` indexes each extracted line with its source position. BM25-style lexical ranking, simple English stemming, query expansion, date and amount boosts, and limited previous-question context select up to eight passages. Short labels can include the next line in the same section. Summary queries sample lines across the text.
- `model.js` runs [Qwen2.5-0.5B-Instruct](https://huggingface.co/onnx-community/Qwen2.5-0.5B-Instruct) through [Transformers.js](https://huggingface.co/docs/transformers.js/en/guides/dtypes) in a dedicated browser worker. Only the selected passages and questions are used as prompt context. Model output must include in-range citation IDs or quote a unique matching span that the app can cite directly. The app also checks numeric literals against cited text. Failed checks display source excerpts.
- `app.js` handles chat, attachment previews, history and citation navigation. `index.html`, `style.css` and `mark.svg` define the UI.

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

There is no upload endpoint, analytics or chat database. The app fetches PDF.js and Transformers.js from jsDelivr, CFB from esm.sh, and model assets from Hugging Face and its delivery hosts as needed. The browser may cache dependencies. This is local processing with external dependencies. For a fully isolated environment, vendor and audit all dependencies before use. The project does not intentionally send document text, filenames or questions to these hosts. Never commit personal documents to a public repository.

Retrieval is lexical and works best with English queries close to the original terms. Summaries are selective. Even a valid source number cannot guarantee that a generated claim is supported. Verify important statements using the highlighted text. Treat untrusted documents as potential prompt injection sources.

## Test

Run `node tests/core.cjs` with Node 22 for the dependency-free core checks. For the browser suite, start the local server above, then in another terminal run

```sh
python tests/fixtures.py
npm install --no-save --ignore-scripts playwright@1.56.1
npx playwright install chromium --only-shell
node tests/browser.cjs
```

The suite covers both session starts, mobile width, session switching, citation navigation and synthetic Office and PDF fixtures. It needs internet for PDF.js. To check generation manually, switch to Local AI on a WebGPU device, ask the sample budget question and verify the citation opens the line containing ₹480,000. The browser suite skips model downloads by default. Run `node tests/inference.cjs` with the local server active to download the model and test a real generated answer using CPU inference.
