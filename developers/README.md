---
license: mit
language:
- en
datasets:
- ChilleD/SVAMP
- openai/gsm8k
- tasksource/ruletaker
tags:
- reasoning
- javascript
- arithmetic
- symbolic-reasoning
- local-inference
---

# Folio Reasoner v1

A small CPU model and evidence-preserving solver for structured tasks, made for reuse across projects. It runs locally with Node.js 18+ or in a browser. There are no API credentials, package dependencies or inference fees. The Python bridge uses Node. The model uses a custom JSON format. Load it with the included runtime.

**Scope** — The learned components select an arithmetic operation and score rule entailment. Explicit arithmetic, rule closure, step execution and graph joins run in code. This is a specialized model. It cannot generate essays, parse arbitrary PDFs, infer missing numbers, or serve as a general chat LLM. You supply the operands, facts or graph. Predicting the operator alone does not solve a word problem.

## Get started

```sh
git clone https://huggingface.co/hishitm/folio-reasoner-v1
cd folio-reasoner-v1
node test.cjs
```

From another Node.js project run `npm install ../folio-reasoner-v1` using the actual path of the clone. Then use the package as follows.

```js
const R = require('folio-reasoner')
const result = R.solve({
  question: 'What is the percentage change?',
  values: [{id:'Jan', value:80}, {id:'Feb', value:100}]
})
console.log(result.status, result.answer, result.unit, result.refs)
// ok 25 % [ 'Jan', 'Feb' ]
```

From the cloned folder you can use `require('./index.cjs')`. For browsers, copy `core.js` and `model.json` to the same folder on your site.

```html
<script src="./core.js"></script>
<script type="module">
  const R = createFolioReasoner(await (await fetch('./model.json')).json())
  console.log(R.solve({op:'median', values:[9,1,4]}))
</script>
```

Python from the cloned folder

```python
from folio_reasoner import reason
print(reason({"op": "mean", "values": [10, 30]}))
```

Any language can send one JSON payload to `node cli.cjs solve` on stdin and read JSON on stdout. Replace solve with predict, run or follow as needed.

## Rules and proof references

```js
R.solve({
  facts: ['Mira is verified', 'If someone is verified then they are active',
          'If someone is active then they are eligible'],
  question: 'Is Mira eligible?'
})
// answer true, depth 2, refs [0,1,2]

R.solve({
  facts: [{id:'receipt', text:'paid'}, {id:'warehouse', text:'packed'}],
  rules: [{id:'policy', if:['paid','packed'], then:'dispatch'}],
  goal: 'dispatch'
})
```

Prefer structured facts and rules for reliable results. The English parser handles short subject–property sentences and simple conditionals. Use one statement per fact. The rules support conjunction and explicit negation. A missing fact yields unknown. Conflicts block conclusions. The runtime bounds inference to 12 rounds and 100,000 rule applications. The proof score estimates support for a positive claim. It is not calibrated. Read status before using answer. The built-in parser is English-only and has limited coverage of names, plurals, pronouns and relations.

## Computation and joins

```js
R.run({
  values: [{id:'sales',value:200}, {id:'costs',value:120}],
  steps: [
    {id:'profit',op:'subtract',inputs:['sales','costs']},
    {id:'margin',op:'share',inputs:['profit','sales']}
  ]
}) // 40 percent, with both source IDs

R.follow({
  start:'Order 42', path:['customer','city'],
  edges:[
    {id:'orders',from:'Order 42',relation:'customer',to:'Ada'},
    {id:'users',from:'Ada',relation:'city',to:'Pune'}
  ]
}) // Pune
```

- `predict(question)` returns a suggested operation, score, margin and feature hits. Scores may be overconfident outside the training domain.
- `solve` accepts a natural language question or a specified `op`. Use explicit operations for repeatable calculations. Available operations are sum, mean, median, count, min, max, multiply, subtract, difference (absolute), divide, change (old to new in percent), and share (part over whole in percent).
- Inputs are ordered, finite numbers or records with unique IDs, numeric values and optional matching units. Use small finite quantities. JavaScript floating point, rounding and unit labels are unsuitable for high-stakes accounting or dimensional algebra. Reject invalid or unexpected user inputs in the caller.
- `run` composes operations by ID. Each step can read previous steps. All source IDs propagate to the final result. `follow` performs unambiguous directed joins. Unknown, conflicting or ambiguous results require review.

## Training and evaluation

The numeric selector is a sparse, multiclass linear softmax classifier over 2,642 unigram, bigram and final-sentence features. Training used 24 shuffled SGD epochs, fixed seed 1337, L2 regularization and integer weight quantization at scale 100. The entailment classifier uses logistic regression over eight features of the parsed proof graph, trained for 45 epochs. The proof graph supplies most of the reasoning signal, including direct and derived support. An explicit derivation is required before returning a fact. No foundation model weights are included.

| Source | Train | Held out | Result |
| --- | ---: | ---: | --- |
| [SVAMP](https://huggingface.co/datasets/ChilleD/SVAMP) | 524 | 205 | 164 correct operations (80.0%) |
| [GSM8K](https://huggingface.co/datasets/openai/gsm8k) | 260 | 74 | 31 correct final operations (41.9%) |
| [RuleTaker](https://huggingface.co/datasets/tasksource/ruletaker) | 467 | 177 | 153 correct binary classifications (86.4%) |
| Original operation prompts and variants | 860 | — | Training only |

These results cover specific filtered subsets. They are **not full benchmark scores or final-answer accuracy**. SVAMP uses single-operator equations. GSM8K uses only the last annotated calculation when it contains one operator. Text passed to the classifier contains the problem only. Both tasks use a 13-class vocabulary including extra operations and an other class. With the confidence gate, SVAMP accepted 191 questions and classified 158 correctly. GSM8K accepted 52 and classified 23 correctly. Avoid autonomous use for complex word problems.

RuleTaker samples come from the beginning of the splits and favor short, depth-one examples. Its closed-world labels can conflict with the runtime's open-world behavior. The proof-gated solver answered 77 of 177 examples and matched all 77 labels, abstaining on 100. That low coverage matters. Functional tests separately include 240 arithmetic checks over 20 sets of numbers plus routing, logic, joins, unsupported inputs and program execution.

### Reproduce locally

```sh
python -m pip install datasets
python prepare.py
node train.cjs
```

The manifest pins upstream Hub revisions and exact zero-based indices. Upstream examples are downloaded for retraining only. Data may require network access and local disk. Samples were selected from the first 700/300 SVAMP, 300/90 GSM8K and 1,800/500 RuleTaker train/test rows. Incomplete required fields and exact repeated input strings were excluded. Similar templates may remain. The training script writes separate retrained files to preserve the original release. Original software and trained parameters are released under MIT. See each dataset card for its terms and attribution.

Credits to Patel, Bhattamishra and Goyal (SVAMP), Cobbe et al. (GSM8K), Clark, Tafjord and Richardson (RuleTaker), and the maintainers of the linked Hugging Face datasets. No user documents were used in training.
