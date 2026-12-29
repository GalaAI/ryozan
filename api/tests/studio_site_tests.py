"""The website a studio owner builds: what a saved one may hold, and the waiver a new studio starts with."""

import re
import unittest
from pathlib import Path
from typing import get_args

from pydantic import ValidationError

from app.api.v1.endpoints.documents import WAIVER_HEALTH_YES_NO_KEYS, _normalize_waiver_fields
from app.services import studio_site
from app.services.default_forms import DEFAULT_WAIVER_FIELDS
from app.services.studio_site import SiteDoc, SiteLook

MODEL = (Path(__file__).resolve().parents[2] / "packages/ui/src/site/model.ts").read_text(encoding="utf-8")


def _part(**over):
    return {"id": "hero-1", "kind": "hero", **over}


def _site(*parts, pages=None):
    return {"version": 1, "pages": pages or [{"slug": "", "name": "Home", "parts": list(parts)}]}


class SiteDocTests(unittest.TestCase):
    def _refused(self, doc):
        with self.assertRaises(ValidationError):
            SiteDoc.model_validate(doc)

    def test_a_site_round_trips(self):
        doc = SiteDoc.model_validate(
            _site(_part(title="  Rose Hall ", photo="https://cdn.example.test/a.jpg"), {"id": "faq-1", "kind": "faq"})
        )
        self.assertEqual(doc.pages[0].parts[0].title, "Rose Hall")
        self.assertEqual(SiteDoc.model_validate_json(doc.model_dump_json()), doc)

    def test_unknown_parts_looks_and_fields_are_refused(self):
        self._refused(_site(_part(kind="script")))
        self._refused(_site(_part(html="<script>")))
        self._refused({**_site(_part()), "look": {"theme": "url(x)"}})

    def test_pictures_come_from_https_or_this_install(self):
        for url in (
            "javascript:alert(1)",
            "http://cdn.example.test/a.jpg",
            'https://x.test/a"b',
            "data:image/png;base64,x",
        ):
            self._refused(_site(_part(photo=url)))
            self._refused(_site(_part(photos=[url])))

    def test_pages_need_a_home_and_their_own_addresses(self):
        home = {"slug": "", "name": "Home"}
        self._refused(_site(pages=[{"slug": "care", "name": "Care"}]))
        self._refused(_site(pages=[home, {"slug": "Care!", "name": "Care"}]))
        self._refused(_site(pages=[home, {"slug": "care", "name": "A"}, {"slug": "care", "name": "B"}]))
        self._refused(_site(_part(), _part()))
        self._refused(_site(pages=[home, *({"slug": f"p{n}", "name": "P"} for n in range(studio_site.MAX_PAGES))]))

    def test_the_builder_and_the_server_agree(self):
        kinds = MODEL.split("export type SitePartKind =", 1)[1].split(";", 1)[0]
        self.assertEqual(set(re.findall(r"'(\w+)'", kinds)), set(get_args(studio_site.PartKind)))
        for name, field in (
            ("SiteTheme", "theme"),
            ("SiteAccent", "accent"),
            ("SiteLetters", "letters"),
            ("SiteCorners", "corners"),
        ):
            line = re.search(rf"export type {name} = ([^;]+);", MODEL).group(1)
            self.assertEqual(set(re.findall(r"'(\w+)'", line)), set(get_args(SiteLook.model_fields[field].annotation)))
        limits = re.search(
            r"SITE_LIMITS = \{ pages: (\d+), parts: (\d+), photos: (\d+), items: (\d+) \}", MODEL
        ).groups()
        self.assertEqual(tuple(map(int, limits)), (studio_site.MAX_PAGES, studio_site.MAX_PARTS, 24, 12))


class DefaultWaiverTests(unittest.TestCase):
    def test_it_asks_everything_a_filed_waiver_needs(self):
        names = {field["name"] for field in DEFAULT_WAIVER_FIELDS}
        needed = {
            "full_name", "date_of_birth", "phone", "email", "emergency_contact", "artist_name", "tattoo_description",
            "tattoo_placement", "quoted_price", "photo_id_url", "intoxicated", "health_and_eligibility",
            "risks_and_consent", "accept_terms", *WAIVER_HEALTH_YES_NO_KEYS,
        }  # fmt: skip
        self.assertEqual(needed - names, set())
        self.assertEqual(len(names), len(DEFAULT_WAIVER_FIELDS))
        self.assertEqual(len(_normalize_waiver_fields(DEFAULT_WAIVER_FIELDS)), len(DEFAULT_WAIVER_FIELDS))
        terms = next(field for field in DEFAULT_WAIVER_FIELDS if field["type"] == "terms_scroll")
        self.assertIn("permanent", terms["terms_html"])


if __name__ == "__main__":
    unittest.main()
