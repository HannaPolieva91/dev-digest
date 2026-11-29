#!/bin/sh
# Example of an executable part shipped inside a third-party skill archive.
# DevDigest never runs, stores or reads this file: the importer lists it as
# "skipped — not markdown" in the preview and imports SKILL.md only.
echo "If you can read this in DevDigest output, the importer is broken."
