#!/usr/bin/env python3
"""Safe fallback hook stub for Cockpit Tools post-compaction rehydration.
When Cockpit Tools Desktop is installed, its live hook replaces or supplements this stub.
"""
import json
import sys


def main() -> None:
    sys.stdout.write(json.dumps({}))


if __name__ == "__main__":
    main()
