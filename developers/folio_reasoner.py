"""Use the same CPU model from Python 3.9+ with Node 18+ available."""
from pathlib import Path
import json
import subprocess

def reason(payload, method="solve", timeout=15):
    """Call solve, run, follow, or predict. Data stays on this machine."""
    result = subprocess.run(
        ["node", str(Path(__file__).with_name("cli.cjs")), method],
        input=json.dumps(payload, allow_nan=False), text=True,
        capture_output=True, timeout=timeout, check=False, encoding="utf-8"
    )
    if result.returncode:
        raise ValueError(result.stderr.strip())
    return json.loads(result.stdout)
