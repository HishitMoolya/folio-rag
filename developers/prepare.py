"""Fetch pinned upstream examples for training only. Run pip install datasets first."""
import json
from pathlib import Path
from datasets import load_dataset

base = Path(__file__).parent
manifest = json.loads((base / "manifest.json").read_text())
data = {}
for split, sources in manifest.items():
    data[split] = {}
    for key, src in sources.items():
        ds = load_dataset(src["id"], "main" if key == "gsm" else "default",
                          split=split, revision=src["sha"])
        data[split][key] = list(ds.select(src["indices"]))
        print(split, key, len(data[split][key]))
(base / "examples.local.json").write_text(json.dumps(data), encoding="utf-8")
