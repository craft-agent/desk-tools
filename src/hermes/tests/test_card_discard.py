"""The prompts of a real discard, drawn on every surface and held against the count that the tool refuses long ones by."""

from __future__ import annotations

import importlib
import json
import unittest
from pathlib import Path

from support import IMPL, ROOT_NAME

card = importlib.import_module(f"{ROOT_NAME}.{IMPL}.card")

#: What the command line's ``target`` prints for some calls, each with its count; ``src/entry/prompt-count.test.ts``
#: holds it against what the tool gives.
PROMPTS = json.loads((Path(__file__).parent / "discard_prompts.json").read_text(encoding="utf-8"))

#: Every surface the plugin knows, one it does not know, and none.
SURFACES = ("telegram", "slack", "discord", "cli", "tui", "desktop", "acp", "unheard-of", None)


def units(text: str) -> int:
    return len(text.encode("utf-16-le")) // 2


class DiscardCardTest(unittest.TestCase):
    def test_no_surface_takes_more_than_the_count(self) -> None:
        for prompt in PROMPTS:
            description = card.parse_description(prompt["description"])
            words = card.parse_words(prompt["words"])
            for name in SURFACES:
                with self.subTest(prompt=prompt["name"], surface=name):
                    message = card.build_message("Discard", ["*"], description, name, words)
                    taken = max(units(message), card.surface_for(name).measure(message))
                    self.assertLessEqual(taken, prompt["units"])

    def test_a_surface_that_holds_the_count_keeps_every_fact(self) -> None:
        for prompt in PROMPTS:
            description = card.parse_description(prompt["description"])
            for name in SURFACES:
                surface = card.surface_for(name)
                if surface.budget is not None and prompt["units"] > surface.budget:
                    continue
                with self.subTest(prompt=prompt["name"], surface=name):
                    message = card.build_message("Discard", ["*"], description, name, card.parse_words(prompt["words"]))
                    for label, value in description.facts:
                        self.assertIn(surface.escape(f"{label}: {value}"), message)


if __name__ == "__main__":
    unittest.main()
