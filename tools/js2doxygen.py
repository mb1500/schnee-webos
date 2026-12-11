#!/usr/bin/env python3
"""Doxygen-Eingabefilter für einfaches JavaScript.

Doxygen kann JavaScript nicht selbst lesen. Dieser Filter gibt nur die
Doxygen-Kommentare (/** ... */) und die direkt folgende Deklaration aus,
übersetzt in eine Form, die Doxygen als C/C++ versteht:

    function name(a, b) {   ->  void name(var a, var b);   (ohne @return)
                            ->  var  name(var a, var b);   (mit @return)
    const NAME = ...;       ->  const var NAME;
    let NAME = ...;         ->  var NAME;

Funktionsrümpfe werden verworfen. Aufruf durch Doxygen (FILTER_PATTERNS):
    python3 tools/js2doxygen.py <datei.js>
"""
import re
import sys

FUNC = re.compile(r"^\s*function\s+(\w+)\s*\(([^)]*)\)")
VAR = re.compile(r"^\s*(const|let|var)\s+(\w+)\s*=")


def convert(lines: list[str]) -> list[str]:
    """Wandelt JavaScript-Zeilen in Doxygen-taugliche Pseudo-C-Zeilen um.

    Args:
        lines: Zeilen der JavaScript-Datei.

    Returns:
        Ausgabezeilen mit Kommentaren und übersetzten Deklarationen.
    """
    out: list[str] = []
    i = 0
    while i < len(lines):
        if lines[i].lstrip().startswith("/**"):
            block = []
            while True:
                block.append(lines[i].strip() if block else lines[i].lstrip())
                if "*/" in lines[i]:
                    break
                i += 1
                if i >= len(lines):
                    break
            i += 1
            text = "\n".join(block)
            out.append(text)
            # nächste nicht-leere Zeile ist die dokumentierte Deklaration
            while i < len(lines) and not lines[i].strip():
                i += 1
            decl = lines[i] if i < len(lines) else ""
            m = FUNC.match(decl)
            if m:
                params = [p.strip() for p in m.group(2).split(",") if p.strip()]
                ret = "var" if ("@return" in text or "\\return" in text) else "void"
                out.append(f"{ret} {m.group(1)}({', '.join('var ' + p for p in params)});")
            else:
                m = VAR.match(decl)
                if m:
                    prefix = "const var" if m.group(1) == "const" else "var"
                    out.append(f"{prefix} {m.group(2)};")
            out.append("")
            continue
        i += 1
    return out


def main() -> int:
    """Liest die Datei aus argv[1] und schreibt das Ergebnis nach stdout."""
    if len(sys.argv) != 2:
        print("Aufruf: js2doxygen.py <datei.js>", file=sys.stderr)
        return 2
    try:
        with open(sys.argv[1], encoding="utf-8") as fh:
            lines = fh.read().splitlines()
    except OSError as err:
        print(f"js2doxygen: {err}", file=sys.stderr)
        return 1
    sys.stdout.write("\n".join(convert(lines)) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
