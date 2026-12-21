"""Build an offline full-corpus application projection; does not activate it."""
from pathlib import Path
from vandy_pipeline.application import build
if __name__=='__main__':build(Path(__file__).resolve().parents[2])
