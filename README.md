# Folio · Local document chat

[![Test Folio](https://github.com/HishitMoolya/folio-rag/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/HishitMoolya/folio-rag/actions/workflows/test.yml)

**[Open Folio](https://folio-rag-six.vercel.app/)** · [Architecture](ARCHITECTURE.md) · [Run locally](#run-locally) · [Deploy](#deployment) · [Developers](https://folio-rag-six.vercel.app/developers/)

Ask questions about up to six files in one chat. Follow a citation to the exact extracted lines, compare evidence across files, or check a reported total. Folio runs in your browser without an account or API key.

## Try a two-document question

1. Download [the order](examples/order.txt) and [the supplier directory](examples/directory.txt) as plain text. Add both to the same chat.
2. Ask **Where is the headquarters of the supplier of Atlas?** The expected answer is Lisbon. Follow both citations to check the supplier and the city.
3. Add [the conflicting update](examples/update.txt) and ask again. The answer should surface both cities for review.

Use the sample files before uploading anything private. The first run can take time while the browser downloads the models.

## Architecture

Folio reads each document in sections and builds a local search index. It routes questions to a structured solver or a LangChain.js retrieval pipeline. Both keep a link back to the source.

```mermaid
flowchart TD
  A["Files and text preview"] --> B["Extract lines and read sections"]
  B --> C["Local index in IndexedDB"]
  C --> D["Question and chat context"]
  D --> E["Calculations, rules and field lookups"]
  D --> F["Hybrid search and reranking"]
  F --> G["Qwen answer and claim checks"]
  E --> H["Result with source lines"]
  G -->|Supported| H
  G -->|Insufficient evidence| I["Withhold unsupported claims"]
```

[See the full design](ARCHITECTURE.md) for the data flow, model roles, citation checks, failure modes and release checklist. Vercel serves the static app. Document text and chat history stay in the browser.

## Reusable reasoning model

[Open the Developers playground](https://folio-rag-six.vercel.app/developers/) · [Model card and weights](https://huggingface.co/hishitm/folio-reasoner-v1) · [SDK and training code](developers/README.md)

Folio Reasoner v1 is a small local model for choosing arithmetic operations and scoring rule-based conclusions. Folio calls it for supported questions with clear labelled operands or explicit logical implications. It links each input to the underlying document. For other questions the Qwen document pipeline remains available. The two components have different roles. This model does not replace a general-purpose LLM.

The model uses 1,251 filtered examples from three public Hugging Face datasets plus 860 synthetic examples. Held-out operator accuracy was 164/205 on the SVAMP subset and 31/74 on the GSM8K subset. The proof classifier matched 153/177 RuleTaker labels. These are individual task scores. See the model card for coverage and limitations.

Run `node developers/test.cjs` to exercise the published weights, arithmetic, rules and graph operations. Try a document containing `January: $80` and `February: $100` on separate lines, then ask “What is the percentage change from January to February?”

## Run locally

Use a recent desktop Chrome or Edge, Node.js 22 and Python 3. From the project directory, run

```sh
npm install --ignore-scripts
npm run build
python -m http.server 8080 --directory dist --bind 127.0.0.1
```

Open [localhost:8080](http://localhost:8080). On Windows you can use `py` instead of `python`. Serve the files over HTTP so the browser can start the AI worker.

1. Select **Try a sample**, use **+**, or drop files onto the chat. Click a file to preview its extracted lines.
2. Send just the file or add a question. The first run downloads several hundred MB of model weights. Folio tries WebGPU first and can use CPU inference. Processing every section can take minutes or longer for large files. Press Stop to interrupt reading. The attachment stays available for a retry while the page is open.
3. Ask “What is the approved budget?” with the sample. Open the citation to check the amount. Try “hello” followed by “what is it about?” or ask “Check for errors”. A greeting alone does not create a session.
4. Add files with a follow-up question. Reopen a conversation from **Recent chats** even after refreshing the page. This restores the original extracted lines, reading notes, vectors and citations without another upload. Starting a separate chat creates a separate index.

## Deployment

Production runs at [folio-rag-six.vercel.app](https://folio-rag-six.vercel.app/). The build bundles LangChain.js into `dist/langchain.js` and copies the chat interface, worker, developer tools and reasoner weights into `dist/`.

1. Import the repository into Vercel, or use the existing `folio-rag` project. Set the root to the repository root, use the Other framework preset and select Node.js 22 for the build.
2. Keep the settings in [vercel.json](vercel.json). Vercel installs dependencies with `npm install --no-audit --no-fund --ignore-scripts`, runs `npm run build` and publishes `dist`. No environment variables or database credentials are needed.
3. Deploy the tested revision to production. Check the [release checklist](ARCHITECTURE.md#release-checklist) on the public domain. The [test workflow](.github/workflows/test.yml) runs independently of deployment.

For GitHub Pages or another static host, publish the **contents of a clean `dist/`** over HTTPS. A raw source checkout lacks the generated LangChain bundle. Keep test fixtures out of the published directory.

## Learning resources

- [freeCodeCamp’s LangChain.js walkthrough](https://www.freecodecamp.org/news/learn-langchain-to-link-llms-with-external-data) informed the use of RunnableSequence and document metadata.
- [freeCodeCamp’s RAG guide](https://www.freecodecamp.org/news/rag-explained-simply-with-a-real-project/) covers hybrid search and reranking. Folio keeps inference and storage in the browser.
- [LangChain.js RunnableSequence](https://reference.langchain.com/javascript/langchain-core/runnables/RunnableSequence) connects the four local stages in `chain.mjs`. No hosted tracing is enabled.

## How answers are built

1. `reader.js` extracts text locally. It omits blank lines, normalizes whitespace and splits long lines at 700 characters. `vectors.js` groups text into passages of up to five extracted lines and 390 characters. `dialogue.js` sends consecutive groups of passages to the same Qwen model for type and topic analysis, with a coverage check before proceeding. Unreliable section notes are discarded. The outline links to representative passages.
2. `model.js` embeds original passages and topic summaries using [MiniLM-L6](https://huggingface.co/Xenova/all-MiniLM-L6-v2). Normalized 384-dimensional vectors, original lines and reading notes live in IndexedDB. Older saved chats rebuild vectors from stored text before the next answer. If storage is unavailable, the active session stays in memory.
3. `chain.mjs` combines ranked semantic matches with line-level BM25-style search. It can search alternate phrasings, split comparisons, use prior context and follow shared names or reference codes. It converts candidates into LangChain documents with file and line metadata. A local [MiniLM cross-encoder](https://huggingface.co/Xenova/ms-marco-MiniLM-L-6-v2) scores question-passage pairs before passage selection. Ranking failure leaves combined search available with a warning. Context is capped at nine passages and 3,400 source characters.
4. `reason.js` checks all extracted lines for recognizable issues. Ask **Check for errors** for invalid calendar dates, reversed periods, conflicting fields, missing values and mismatched simple totals. Findings link to the values used. Timeline queries merge overlapping periods and exclude gaps. Averages, sums and pairwise differences are calculated for simple, consistently labelled data. Inspect the listed inputs to verify scope.
5. [Qwen2.5-0.5B-Instruct](https://huggingface.co/onnx-community/Qwen2.5-0.5B-Instruct) reads sections and generates cited answers. The local verifier checks citation IDs, terms, number ranges and negation. For generated paraphrases it also uses [MobileBERT MNLI](https://huggingface.co/Xenova/mobilebert-uncased-mnli) to estimate whether each claim follows from its cited evidence. If verification fails, the app can retry once or withhold unsupported text. If the verifier is unavailable, only exact sentence matches survive this step. Structured computations and extractive overviews have their own line references and bypass neural verification. These checks reduce unsupported answers but do not guarantee accuracy.
6. Expand **View supporting passages** on a generated answer to see candidate counts, selected passages, supported sentences and clickable source lines. Models run on the device. On first use the embedding, reranking and verification downloads add roughly 73 MB to the main model download. A browser may need to download them again if it cannot cache them.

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
python -c "import shutil; shutil.copytree('fixtures', 'dist/fixtures', dirs_exist_ok=True)"
npm install --no-save --ignore-scripts playwright@1.56.1
npx playwright install chromium --only-shell
node tests/browser.cjs
```

The browser suite stubs generation to test document extraction, mobile layout, section coverage, citation highlighting, persistence, deletion and interrupted reads. PDF.js and other runtime modules require internet access. Run `node tests/inference.cjs` with the server active for a separate Chromium test that downloads the models and exercises the actual CPU pipeline, including semantic retrieval, cited answers, document overviews and saved chats.
