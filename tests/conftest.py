import sys
from pathlib import Path

# Make the packages under src/ importable in tests (local run and Docker).
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))
