# Folio · Local document chat

[Open Folio](https://folio-rag-six.vercel.app/). Ask questions about up to six files in a browser. Click any citation to open a searchable text preview with the matching lines highlighted. Raw files and chats stay in memory until you reload the page. Semantic vectors are stored in this browser for reuse. Local mode needs no account, API key or application server. Free cloud mode is optional.

## Run locally

Use a recent desktop Chrome or Edge. From the project directory, run

```sh
python -m http.server 8080 --bind 127.0.0.1
```

Open [localhost:8080](http://localhost:8080). On Windows you can use `py` instead of `python`. Serve the files over HTTP so the browser can start the AI worker.

1. Select **Try a sample**, use **+**, or drop files onto the chat. Click a file to preview its extracted lines.
2. **Local AI** is selected by default. First use downloads MiniLM for embeddings and two quantized language models totalling several hundred MB. The reader processes every section, so long documents can take minutes or more on CPU. Select **Sources only** for semantic passage search without generation. WebGPU is preferred for generation. CPU inference can take longer.
3. Press the arrow with the question blank to start reading, or ask a question immediately. You can say “hello” before attaching a file. A document session only starts once an attachment has readable text. Try “What is the approved budget?” with the sample.
4. Click a citation to inspect the source. Add more documents with a follow-up question, or start a new chat to change the source set.

## Optional free cloud answers

1. Open **Local AI → Free cloud** and review the disclosure. Select **Sign in with OpenRouter** and approve the connection in the new tab. Return to the original Folio tab.
2. Attach a non-sensitive document, then ask a question. Folio uses the [OpenRouter free router](https://openrouter.ai/docs/guides/routing/routers/free-router) with the fixed identifier `openrouter/free`. There is no paid model fallback. Provider, availability, quality and rate limits can vary.
3. Switch to **Local AI** or **Sources only** to turn off cloud answers. New chats revert to local processing. **Disconnect OpenRouter** drops the in-memory credential. To invalidate the issued key, revoke it in [OpenRouter settings](https://openrouter.ai/settings/keys).

The browser uses [OAuth PKCE](https://openrouter.ai/docs/guides/overview/auth/oauth) with a short-lived sign-in attempt. The app requests a one-day key expiry and stores the issued key only in memory. Use HTTPS or localhost and allow the sign-in window. Never commit API keys to this repository.

When enabled, Folio can send the question, context for follow-ups and selected excerpts to OpenRouter and a model provider. The raw attachment stays local, but the excerpts could include an entire short document, links, names or contact information. Provider data policies vary. Use local mode for sensitive material. Extraction, indexing and arithmetic remain local.

## Document overviews

Try “hello” and then “what is it about?” after attaching a file. In local mode, broad overview questions use the extracted title, profile, opening text and section headings with direct line citations. This avoids relying on a small model to generate a perfectly cited paragraph. In cloud mode, a response that lacks usable citations falls back to this local overview. Specific factual questions continue through retrieval and citation validation.

## Deploy to GitHub Pages

In [Pages settings](https://github.com/hishitm/folio-rag/settings/pages), choose **Deploy from a branch**, select **main** and **/ (root)** and click **Save**. Wait for the Pages build to finish. GitHub will display the deployed address. No build step, secrets or environment variables are needed. See the [GitHub Pages guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site).

## Two local language models

- **Reader** · [Qwen2.5-0.5B-Instruct](https://huggingface.co/onnx-community/Qwen2.5-0.5B-Instruct) reads all extracted passages in sections of up to 3,100 characters. It proposes document types and writes short section notes. Each note links to a representative passage. The outline is available when starting a chat with just a file or asking what type of document it is. Section notes are in memory and are re-created after a reload. On failure the app reports incomplete analysis. Switch to **Sources only** to skip both language models.
- **Conversation** · [SmolLM2-360M-Instruct](https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct) interprets questions and handles small talk. Common greetings, thanks and help have instant replies. For questions, the model proposes a standalone retrieval query using up to three recent document exchanges. The app keeps the original wording, rejects unsupported query expansions and ignores greetings when resolving follow-ups.
- Both models use pretrained weights with local inference. MiniLM is a separate embedding encoder. Section notes help rank retrieval results. Only the original text is cited as evidence. A model can misunderstand an ambiguous reference, misidentify a document or miss a relevant detail. Inspect the source when accuracy matters.

## How answers are built

1. `reader.js` extracts text locally. Blank lines are omitted, whitespace normalized and long lines split at 700 characters. A citation opens the relevant extracted lines and, where available, the page, slide or spreadsheet row.
2. `vectors.js` groups all lines into passages of up to five lines and 390 characters within a source section. `model.js` embeds batches locally with [MiniLM](https://huggingface.co/Xenova/all-MiniLM-L6-v2), yielding 384-dimensional normalized vectors. A document centroid, opening passage, category exemplars and structural signals estimate the type. Diversity selection provides representative passages for overviews.
3. The browser's IndexedDB stores a vector collection under a content hash. It contains embeddings, source offsets, a centroid and a type label. Reattaching the same extracted content avoids re-embedding. Exact cosine similarity search runs in memory over the active documents. `rag.js` adds a small lexical boost for precise matches. If storage fails, embeddings remain in memory for the session. If embedding fails, the UI reports the fallback to text retrieval.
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

Use **Help & privacy → Clear saved vectors** to erase the local index. Deleting a chat or reloading clears conversation state but leaves cached vectors available. Embeddings can leak information about their sources. Avoid shared browsers for sensitive files. There is no upload endpoint, analytics or remote chat database. The app fetches PDF.js and Transformers.js from jsDelivr, CFB from esm.sh, and model assets from Hugging Face and its delivery hosts as needed. The browser may cache dependencies. Local AI and Sources only use local processing with external dependencies. For a fully isolated environment, vendor and audit all dependencies before use. The project does not intentionally send document text, filenames or questions to these hosts. Never commit personal documents to a public repository.

Retrieval and generation work best with English. The full text is indexed, but the small local model sees selected passages. Summaries can miss details, and the type classifier can be wrong. Automatic checks cover common structured patterns, not arbitrary reasoning, grammar or external fact verification. Dates assume inclusive calendar months. Year-only spans use the difference between the years. Ambiguous layouts, separate tables and complex accounts require manual review. Even a valid source number cannot guarantee that a generated claim is supported. Verify important statements using the highlighted text. Treat untrusted documents as potential prompt injection sources.

## Test

Run `node tests/core.cjs` with Node 22 for the dependency-free core checks. For the browser suite, start the local server above, then in another terminal run

```sh
python tests/fixtures.py
npm install --no-save --ignore-scripts playwright@1.56.1
npx playwright install chromium --only-shell
node tests/browser.cjs
```

The browser suite simulates the OpenRouter OAuth and completion endpoints to check the PKCE exchange, model selection, citation filtering and rate limits without a real credential. The suite covers both session starts, mobile width, session switching, citation navigation and synthetic Office and PDF fixtures. It needs internet for PDF.js. To check generation manually, switch to Local AI in Chrome, ask the sample budget question and verify the citation opens the line containing ₹480,000. The browser suite downloads the embedding model. The inference suite also runs both language models, checks the greeting-to-overview flow on a fictional PDF CV and verifies the cited sample answer. Run `node tests/inference.cjs` with the local server active to download the model and test a real generated answer using CPU inference.
