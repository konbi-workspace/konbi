"""The example project of the dev stack: one house renovation, told through every app.
Only data. Dates are days from the day the example is made (negative: past), so it is
always current. People outside the team use reserved example domains: nothing is sent.
Used by assets.py (pictures and documents), seed.py (mail, files, tasks, calendar,
contacts, photos) and chat.py (the project's room)."""
import datetime as dt, re

NAME, REF = "Lambert house renovation", "2026-042"
LEAD = "alice"                                   # makes the project
TEAM = ["alice", "bob", "lip"]
MARK = "example-project.konbi.test"              # in message ids and uids: how removal finds them

def date(offset, today=None):
    """The day `offset` days from today, moved off a weekend (Saturday: Friday, Sunday:
    Monday); today stays today."""
    today = today or dt.date.today()
    day = today + dt.timedelta(days=offset)
    return day + dt.timedelta(days={5: -1, 6: 1}.get(day.weekday(), 0) if offset else 0)

def say(text, today=None):
    """A text with its {d+N} written out."""
    return re.sub(r"\{d([+-]\d+)\}", lambda m: "{d:%A} {d.day} {d:%B}".format(d=date(int(m[1]), today)), text)

PEOPLE = {   # key: (name, address, role in the project; None: a team member)
    "alice": ("Alice Test", "alice@konbi.test", None),
    "bob": ("Bob Test", "bob@konbi.test", None),
    "lip": ("lip", "lip@konbi.test", None),
    "claire": ("Claire Lambert", "claire.lambert@example.com", "Client"),
    "marc": ("Marc Petit", "marc.petit@petit-structures.example", "Structural engineer"),
    "nadia": ("Nadia Rossi", "nadia@rossi-joinery.example", "Joinery workshop"),
    "town": ("Planning office", "planning@townhall.example", "Town planning"),
}

# {d+N} in a text is replaced by the weekday and date N days from today (weekends moved:
# see date()).
EMAILS = [
    dict(key="brief", day=-41, at="09:12", frm="claire", to=["alice"], cc=["lip"], files=["Client brief.pdf"],
         subject="Our house on Rue des Tilleuls: what we'd like to do",
         text="""Hello Alice,

As discussed, here is our brief for the house. In short: open the kitchen onto the garden, redo the two bathrooms, and turn the attic into a bedroom for our daughter.

We'd like to move back in before the summer. Our budget is around 180,000 euros, joinery included.

Kind regards,
Claire"""),
    dict(key="brief-re", day=-40, at="11:03", frm="alice", to=["claire"], cc=["lip"], reply="brief",
         text="""Dear Claire,

Thank you, the brief is very clear. We'll start with a measured survey and ask a structural engineer to look at the wall between the kitchen and the dining room.

I'll send you a first sketch within three weeks.

Best regards,
Alice"""),
    dict(key="survey", day=-30, at="16:47", frm="marc", to=["alice", "bob"], files=["Structural survey.pdf", "Existing ground floor.jpg"],
         subject=f"{REF} Structural survey, Rue des Tilleuls",
         text="""Alice, Bob,

Attached is my survey. The kitchen wall is load-bearing: it can be opened over 3.20 m with a steel beam (HEA 180, to be confirmed once the floor above is opened). The cellar shows rising damp on the north side, which I would treat before any finishes.

Marc"""),
    dict(key="asbestos", day=-27, at="08:30", frm="alice", to=["bob"],
         subject=f"{REF} Asbestos survey before demolition",
         text="""Bob,

The house dates from 1962, so we need the asbestos survey before any demolition. Could you book it this week and put the report in the project folder?

Thanks,
Alice"""),
    dict(key="asbestos-re", day=-26, at="14:05", frm="bob", to=["alice"], reply="asbestos",
         text="""Booked: the surveyor comes on {d-19}. Report within five working days.

Bob"""),
    dict(key="sketch", day=-20, at="18:20", frm="alice", to=["claire"], cc=["lip"], files=["Proposed ground floor.jpg", "Rear elevation.jpg", "Kitchen concept.jpg"],
         subject=f"{REF} First sketches",
         text="""Dear Claire,

Here are the first sketches: the new ground floor, the garden front with its wide glazed opening, and an idea for the kitchen.

Tell me what you like and what you don't; we can go through them together.

Alice"""),
    dict(key="kitchen", day=-17, at="21:14", frm="claire", to=["alice"], reply="sketch", files=["Material samples.jpg"],
         text="""Alice, we love it!

For the kitchen we'd go for the oak fronts with the dark green island, like on the attached samples. Is a larder cupboard possible next to the fridge?

Claire"""),
    dict(key="permit", day=-12, at="10:02", frm="town", to=["alice"], files=["Permit application receipt.pdf"],
         subject=f"Receipt of your application {REF}: change to the garden front",
         text="""Madam,

We have registered your application for the change to the garden front. The instruction period ends on {d+18}. Additional documents may be requested until {d+4}.

Planning office"""),
    dict(key="quote", day=-8, at="17:31", frm="nadia", to=["alice"], cc=["lip"], files=["Joinery quote.pdf"],
         subject=f"{REF} Joinery quote",
         text="""Hello,

Please find our quote for the kitchen, the larder and the attic wardrobes: 38,400 euros excluding VAT. It is valid until {d+10}. Lead time is ten weeks from your order.

Best regards,
Nadia Rossi"""),
    dict(key="cellar", day=-5, at="12:48", frm="bob", to=["alice", "lip"], files=["Cellar north wall.jpg", "Roof valley.jpg"],
         subject=f"{REF} Damp in the cellar and a cracked tile",
         text="""Alice,

Two things from this morning's visit. The north wall in the cellar is wet up to about 60 cm, worse than in Marc's report. And the roof valley above the future bedroom has cracked tiles.

I suggest we ask the roofer for a price before the attic work starts.

Bob"""),
    dict(key="beam", day=-3, at="09:55", frm="marc", to=["alice"], reply="survey", files=["Beam calculation.pdf"],
         text="""Alice,

With the floor opened up, the HEA 180 is confirmed. Could you approve the attached calculation by {d+4}? The steel supplier needs three weeks.

Marc"""),
    dict(key="meeting", day=-1, at="19:06", frm="claire", to=["alice"], unread=True,
         subject=f"{REF} Can we meet on site on {{d+3}}?",
         text="""Hello Alice,

Could we meet on site on {d+3} at 10:00? We'd like to decide about the kitchen and see the cellar with you. My husband can only stay until 11:30.

Claire"""),
    # Not tagged: the mail linker adds it by itself (the reference is in the subject).
    dict(key="beam-date", day=0, at="now", frm="marc", to=["alice", "bob"], unread=True, link=False,
         subject=f"{REF} Beam delivery",
         text="""The supplier can deliver the beam on {d+23}, early morning. Can someone be on site?

Marc"""),
    # Not tagged and without the reference: for "Find emails" on the project page.
    dict(key="roofer", day=-2, at="15:20", frm="nadia", to=["alice"], unread=True, link=False,
         subject="Measurements for the attic wardrobes",
         text="""Hello Alice, could we take the attic measurements for the Lambert house renovation next week? Nadia"""),
]

TASKS = [   # (key, from email, title, who makes it, assignee, due day, priority 0-5, done, comments [(who, text)])
    ("survey-visit", "brief", "Measured survey of the house", "alice", "bob", -33, 2, True, []),
    ("asbestos", "asbestos", "Book the asbestos survey", "bob", "bob", -22, 3, True, [("bob", "Booked, report to follow."), ("alice", "Thanks!")]),
    ("damp", "survey", "Get a price for treating the cellar damp", "alice", "bob", -2, 3, False, [("bob", "Two companies contacted, one visit planned.")]),
    ("larder", "kitchen", "Add the larder cupboard to the kitchen drawings", "alice", "alice", 2, 2, False, []),
    ("permit", "permit", "Check whether the planning office asks for more documents", "alice", "alice", 4, 3, False, []),
    ("beam", "beam", "Approve the beam calculation", "alice", "lip", 4, 4, False, [("alice", "Could you double-check the span?")]),
    ("quote", "quote", "Answer Rossi Joinery before the quote expires", "alice", "alice", 9, 3, False, []),
    ("roof", "cellar", "Ask the roofer for a price on the valley", "alice", "bob", 6, 2, False, []),
]

EVENTS = [   # (key, from email, title, day, time or None (all day), minutes, place, who has it, notes)
    ("kickoff", "brief-re", "Kick-off with Claire Lambert", -37, "14:00", 90, "Our office", ["alice", "lip"], "Brief, budget, planning."),
    ("asbestos", "asbestos-re", "Asbestos survey on site", -19, "08:30", 180, "Rue des Tilleuls", ["alice", "bob"], "Surveyor needs access to attic and cellar."),
    ("sketches", "sketch", "Sketch review with the client", -15, "17:30", 60, "Our office", ["alice", "lip"], ""),
    ("site", "meeting", "Site meeting: kitchen and cellar", 3, "10:00", 90, "Rue des Tilleuls", ["alice", "bob", "lip"], "Claire's husband leaves at 11:30."),
    ("docs", "permit", "Planning: last day for requests for documents", 4, None, 0, "", ["alice"], ""),
    ("joinery", "quote", "Rossi Joinery quote expires", 10, None, 0, "", ["alice", "lip"], ""),
    ("beam", "beam-date", "Beam delivery", 23, "07:30", 60, "Rue des Tilleuls", ["bob"], "Someone must be on site."),
]

# The Drive folder: {path under the project folder: asset}
FILES = {
    "01 Brief/Client brief.pdf": "Client brief.pdf",
    "02 Survey/Structural survey.pdf": "Structural survey.pdf",
    "02 Survey/Beam calculation.pdf": "Beam calculation.pdf",
    "02 Survey/Existing ground floor.jpg": "Existing ground floor.jpg",
    "03 Design/Proposed ground floor.jpg": "Proposed ground floor.jpg",
    "03 Design/Rear elevation.jpg": "Rear elevation.jpg",
    "03 Design/Kitchen concept.jpg": "Kitchen concept.jpg",
    "03 Design/Material samples.jpg": "Material samples.jpg",
    "04 Permits/Permit application receipt.pdf": "Permit application receipt.pdf",
    "05 Costs/Joinery quote.pdf": "Joinery quote.pdf",
    "05 Costs/Budget.csv": "Budget.csv",
    "06 Meetings/Minutes - kick-off.pdf": "Minutes - kick-off.pdf",
}

# Photos of the project's album: (asset, day taken)
PHOTOS = [("Street front.jpg", -37), ("Garden front before.jpg", -37), ("Kitchen before.jpg", -37),
          ("Attic before.jpg", -30), ("Cellar north wall.jpg", -5), ("Roof valley.jpg", -5),
          ("Floor opened.jpg", -3), ("Material samples.jpg", -17)]

CHAT = [   # (key, who, text, attachments, thread root key or None, reactions [(who, emoji's name)])
    ("hello", "alice", f"This room is for **{NAME}** ({REF}). Decisions still go in the project's emails, tasks and folder.", [], None, [("bob", "+1"), ("lip", "+1")]),
    ("visit", "bob", "Back from the site. The cellar is wetter than I expected, photo below.", ["Cellar north wall.jpg"], None, [("alice", "eyes")]),
    ("height", "alice", "Ouch. How high does it go?", [], "visit", []),
    ("height-re", "bob", "About 60 cm on the whole north wall. I mailed you the details.", [], "visit", []),
    ("price", "lip", "Let's have a price before we promise the client a date.", [], "visit", [("bob", "white_check_mark")]),
    ("kitchen", "alice", "Claire picked oak fronts and the dark green island 🎉", ["Kitchen concept.jpg"], None, [("lip", "tada"), ("bob", "heart")]),
    ("beam", "alice", "@lip can you check the beam calculation? Marc needs an answer this week.", ["Beam calculation.pdf"], None, []),
    ("beam-re", "lip", "I'll do it tomorrow morning.", [], "beam", [("alice", "pray")]),
    ("meeting", "bob", "Site meeting with the client is in the calendar. I'll bring the damp meter.", [], None, [("alice", "+1")]),
]
