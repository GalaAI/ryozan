"""
The consent waiver a new studio starts with.

Check-in, /waiver and the staff "Send Waiver" action all look for an active waiver named DEFAULT_WAIVER_NAME, and
nothing created one, so a new install could not take a waiver at all. This writes one when the studio has none by
that name. It is a starting point in plain, general words: the owner edits it under Scrolls and should have it
checked against the rules where they work. A studio that already has the form, active or not, is never touched.
"""

import json

from sqlalchemy import insert, select
from sqlalchemy.ext.asyncio import AsyncConnection

from app.models.document import DocumentTemplate

DEFAULT_WAIVER_NAME = "Tattoo Consent Waiver"

_TERMS_HTML = """
<p><strong>Please read every line. Ask your artist about anything that is not clear before you sign.</strong></p>
<h4>Your choice</h4>
<p>You are 18 or older. You chose to get this tattoo yourself, nobody pressured you, and you had time to ask
questions about the design, the placement and the process.</p>
<h4>The risks</h4>
<ul>
<li>A tattoo is permanent. Removal is costly, may leave scars and may not work fully.</li>
<li>Tattooing breaks the skin. Infection, scarring, swelling, bruising and allergic reaction to ink, soap, gloves
or bandages can happen, even when everything is done right.</li>
<li>Colors and lines look different on different skin, and they soften and fade with time and sun.</li>
<li>Some health conditions and medicines raise these risks. You told us about yours truthfully.</li>
</ul>
<h4>Your part</h4>
<ul>
<li>You are not under the influence of alcohol or drugs.</li>
<li>You checked the design, the spelling and the placement before we start.</li>
<li>You will follow the aftercare instructions, and see a doctor if you notice signs of infection.</li>
</ul>
<h4>Agreement</h4>
<p>You accept these risks and agree that the studio and your artist are not responsible for results that come from
a risk listed here, from health facts you did not share, or from not following aftercare. This does not take away
rights the law says you cannot give up.</p>
""".strip()

_YES_NO = ["No", "Yes"]


def _field(name: str, label: str, kind: str = "text", required: bool = True, **extra) -> dict:
    return {"name": name, "label": label, "type": kind, "required": required, **extra}


DEFAULT_WAIVER_FIELDS: list[dict] = [
    _field("full_name", "Full legal name"),
    _field("date_of_birth", "Date of birth", "date"),
    _field("phone", "Phone", "tel"),
    _field("email", "Email", "email"),
    _field("street_address", "Home address"),
    _field("emergency_contact", "Emergency contact name and phone"),
    _field("artist_name", "Your artist", "artist_select"),
    _field("tattoo_description", "Tattoo description", maxLength=180),
    _field("tattoo_placement", "Tattoo placement", "body_map"),
    _field("quoted_price", "Price you agreed on", placeholder="$"),
    _field("photo_id_url", "Photo ID", "file", accept="image/*,application/pdf"),
    _field("intoxicated", "Had alcohol or drugs today?", "select", options=_YES_NO),
    _field("pregnant", "Pregnant or nursing?", "select", options=_YES_NO),
    _field("blood_thinners", "Taking blood thinners?", "select", options=_YES_NO),
    _field("blood_disorder", "Any bleeding or blood condition?", "select", options=_YES_NO),
    _field("skin_condition", "Any skin condition where the tattoo goes?", "select", options=_YES_NO),
    _field("allergies", "Allergies (ink, latex, soap, metals)", "textarea", False),
    _field("medical_conditions", "Health conditions and medicines we should know about", "textarea", False),
    _field(
        "waiver_terms",
        "Read the waiver terms",
        "terms_scroll",
        terms_title="Waiver terms",
        terms_html=_TERMS_HTML,
    ),
    _field("risks_and_consent", "I read the waiver terms and my questions were answered.", "checkbox"),
    _field("health_and_eligibility", "I am 18 or older, sober, and my health answers are true.", "checkbox"),
    _field("accept_terms", "I choose to get this tattoo.", "checkbox"),
]


async def ensure_default_waiver(conn: AsyncConnection) -> bool:
    """Add the starting waiver when no form has its name. True when one was added. The caller commits."""
    named = select(DocumentTemplate.id).where(DocumentTemplate.name == DEFAULT_WAIVER_NAME).limit(1)
    if (await conn.execute(named)).scalar():
        return False
    await conn.execute(
        insert(DocumentTemplate).values(
            name=DEFAULT_WAIVER_NAME,
            category="waiver",
            description="Consent form every client signs before a tattoo.",
            fields_json=json.dumps({"fields": DEFAULT_WAIVER_FIELDS}),
            requires_signature=True,
        )
    )
    return True
