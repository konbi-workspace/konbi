"""A small architecture studio's chat: only data, for chat.py and assets.py.

A message is m(day, "HH:MM", who, text, ...). `day` counts working days back from the
latest one (0), so the conversation is always recent. In a text, {wd+N} is the weekday N
working days after the message's own (negative: before). Options:
  key="x"         a name other messages point at
  thread="x"      a reply in the thread of x
  reply="x"       quotes x
  react="+1:bob,ines; tada:tom"     emoji's name : who
  files=[...]     pictures and documents assets.py draws
  edited=3        corrected 3 minutes later
  pin=True        pinned in its room
Everyone and everything here is invented; outside addresses use reserved example domains."""

# key: (username, name, skin, hair, shirt, hair style). alice and bob are the stack's test accounts.
PEOPLE = {
    "camille": ("camille.roux", "Camille Roux", "#f1c7a5", "#5a3825", "#2f6f6a", "bob"),
    "hugo": ("hugo.bernard", "Hugo Bernard", "#d9a07a", "#2b1d14", "#c0662b", "short"),
    "ines": ("ines.moreau", "Inès Moreau", "#e8b48c", "#171210", "#8e4a8f", "bun"),
    "karim": ("karim.benali", "Karim Benali", "#b97e55", "#120e0b", "#35609c", "crop"),
    "lea": ("lea.fontaine", "Léa Fontaine", "#f3d0b4", "#b8742f", "#b5455a", "long"),
    "tom": ("tom.girard", "Tom Girard", "#eec1a0", "#8a6a3a", "#5c7a39", "curly"),
}
ACCOUNTS = ["alice", "bob"]          # existing people who also talk
LISTENERS = ["lip"]                  # existing people who are only added to the rooms

# (name, group, description). "announcements" exists already; #general is left alone.
ROOMS = [
    ("announcements", None, ""),
    ("studio", "Studio", "Everyday studio talk"),
    ("design-review", "Studio", "Drawings, renders and second opinions"),
    ("site", "Studio", "From the building sites: photos, snags, who's where"),
    ("suppliers", "Studio", "Quotes, lead times, samples"),
    ("it-help", "Studio", "Printers, plotter, passwords"),
    ("lunch", "Break room", "Where, when, who's coming"),
    ("random", "Break room", "Everything else"),
    ("inspiration", "Break room", "Things worth stealing (politely)"),
]
NOTICES = {
    "announcements": "Studio meeting every Monday at 09:30. Timesheets by Friday noon.",
    "lunch": "Fridge is cleared out on Friday at 17:00. Label your boxes!",
}


def m(day, at, who, text, **more):
    return dict(day=day, at=at, who=who, text=text, **more)


CHAT = {
"announcements": [
    m(-9, "09:02", "lea", "Welcome to **Tom**, who joins us as an intern for six months 👋 Tom sits next to Camille. Please be kind about the coffee machine.", key="welcome", react="tada:camille,hugo,ines,karim,alice,bob; wave:camille,ines"),
    m(-9, "09:20", "tom", "Thanks everyone, happy to be here!", thread="welcome", react="heart:lea"),
    m(-9, "09:31", "hugo", "Rule one: whoever empties the water tank refills it.", thread="welcome", react="joy:tom,ines"),
    m(-6, "08:55", "karim", "New shared calendar rule: site visits go in the calendar **with the address**, so nobody has to ask where you are.", react="+1:hugo,camille,alice,lea"),
    m(-3, "17:10", "lea", "Studio dinner on {wd+6} at 20:00, Chez Mado. Tell me about allergies in this thread.", key="dinner", pin=True, react="fork_and_knife:tom,ines; +1:camille,hugo,karim,bob,alice"),
    m(-3, "17:18", "ines", "No shellfish for me, otherwise anything.", thread="dinner"),
    m(-3, "17:42", "bob", "Vegetarian, if they can.", thread="dinner", react="white_check_mark:lea"),
    m(-2, "09:05", "lea", "They can. Booked for nine people.", thread="dinner", reply=None),
    m(0, "08:48", "camille", "The Dupont villa permit is **granted** 🎉 Nine weeks of waiting, zero extra documents. Well done all.", key="permit", react="tada:lea,hugo,ines,karim,tom,alice,bob; clap:karim,lea"),
    m(0, "09:03", "karim", "Then the site start stays as planned. I'll send the new planning this afternoon.", thread="permit", react="+1:camille,hugo"),
],
"studio": [
    m(-9, "10:14", "tom", "Where do I find the drawing templates?"),
    m(-9, "10:16", "camille", "Drive › konbi › Templates. Use the A1 title block with the studio logo, not the old one.", react="pray:tom"),
    m(-9, "10:18", "alice", "And please save your files with the project reference first. Future you says thanks.", react="+1:camille,karim"),
    m(-8, "14:02", "hugo", "Has anyone seen the laser measure? The yellow one."),
    m(-8, "14:05", "ines", "Tom borrowed it to measure the plant."),
    m(-8, "14:06", "tom", "It was for science. It's on my desk 🙈", react="joy:hugo,ines,lea; seedling:camille"),
    m(-7, "09:40", "karim", "Meeting notes:\n1. Dupont villa: permit still pending\n2. Martin fit-out: furniture order due {wd+4}\n3. Lambert house: engineer on site {wd+2}\n4. We need a second pair of site boots", key="notes", react="white_check_mark:camille,alice"),
    m(-7, "09:52", "lea", "Boots ordered, size 43. Speak now if that's useless to you.", thread="notes"),
    m(-7, "10:01", "ines", "Useless to me (37). I'll bring mine.", thread="notes", react="sweat_smile:lea"),
    m(-6, "11:30", "bob", "Reminder that the van is booked {wd+1} morning for the Martin samples.", react="+1:hugo"),
    m(-4, "16:12", "camille", "Could someone proofread the Martin presentation before it leaves tonight?", key="proof"),
    m(-4, "16:15", "alice", "Send it over, I have 30 minutes.", thread="proof"),
    m(-4, "16:58", "alice", "Done. Two typos and one floor plan that still said \"existing\". Fixed.", thread="proof", react="heart:camille; eyes:tom"),
    m(-2, "09:12", "lea", "Timesheets 👀 Four still missing from last week.", react="see_no_evil:tom,hugo"),
    m(-2, "09:15", "hugo", "Doing it now. Promise.", react="joy:lea"),
    m(-1, "15:22", "tom", "First model of the Lambert attic is up in design-review, be gentle.", react="muscle:camille,ines"),
    m(0, "10:20", "karim", "Planning for the next two weeks is in the project folders. Shout if your week looks impossible.", react="+1:camille,ines,hugo"),
    m(0, "12:02", "ines", "It looks merely improbable. I'll take it.", react="joy:karim,tom,lea"),
],
"design-review": [
    m(-8, "11:05", "camille", "Martin office: two options for the reception wall. A is oak slats, B is the deep blue plaster. Votes?", key="wall", files=["Reception option A.jpg", "Reception option B.jpg"], react="a:ines,tom; b:alice,karim"),
    m(-8, "11:12", "ines", "A. The blue is lovely, but they have north light only, it will turn grey in winter.", thread="wall", react="+1:camille"),
    m(-8, "11:20", "karim", "B is 2 400 € cheaper though.", thread="wall"),
    m(-8, "11:26", "ines", "A with shorter slats and a plaster band underneath gets us most of the saving.", thread="wall", react="bulb:camille,karim"),
    m(-8, "11:40", "camille", "Sold. I'll draw the mix.", thread="wall", react="white_check_mark:ines,karim"),
    m(-6, "15:03", "ines", "Material samples for Dupont arrived. The terrazzo is warmer than on screen, I like it a lot.", files=["Material samples.jpg"], react="heart_eyes:camille,lea; +1:alice"),
    m(-6, "15:09", "camille", "Agreed. Keep the brass trim away from it, one star per room."),
    m(-5, "17:31", "alice", "Dupont ground floor, revision C. Changes: wider sliding door, larder moved, WC door now opens outwards.", key="revc", files=["Dupont ground floor C.jpg"], pin=True),
    m(-5, "17:38", "hugo", "Check the sliding door lintel: 3.60 m needs the bigger profile.", thread="revc", react="eyes:alice"),
    m(-4, "09:10", "alice", "Good catch. Sent to the engineer.", thread="revc"),
    m(-1, "15:10", "tom", "Lambert attic, first model. The wardrobe sits under the low side, bed against the gable.", key="attic", files=["Attic model.jpg"], react="clap:camille,ines,alice"),
    m(-1, "15:24", "camille", "Really good start! Two things: head height at the foot of the stair, and where does the radiator go?", thread="attic"),
    m(-1, "15:30", "tom", "Stair is at 2.05 m. Radiator… I had not thought about the radiator.", thread="attic", react="joy:camille"),
    m(-1, "15:33", "ines", "Nobody ever has. Under the window, low model.", thread="attic", react="+1:tom"),
    m(0, "11:14", "tom", "V2 with the radiator and a rooflight above the stair.", thread="attic", files=["Attic model V2.jpg"], react="fire:camille; heart:ines"),
    m(0, "11:41", "camille", "That rooflight is doing all the work. Show it to Claire {wd+2}.", thread="attic", react="star_struck:tom"),
],
"site": [
    m(-8, "07:52", "hugo", "At the Martin office. Electrician is here, plasterer is *not*.", react="eyes:karim"),
    m(-8, "08:20", "karim", "Called them. Van trouble, they'll be there at 10.", react="+1:hugo"),
    m(-7, "16:40", "hugo", "Cellar wall at the Lambert house after two dry days. Better, not dry.", key="damp", files=["Cellar wall.jpg"]),
    m(-7, "16:48", "alice", "Can we get a damp reading before the contractor quotes?", thread="damp"),
    m(-7, "17:02", "hugo", "Yes, meter is in the van. {wd+1} morning.", thread="damp", react="pray:alice"),
    m(-6, "09:15", "hugo", "Reading: 18 % at 20 cm, 9 % at 1 m. Rising damp confirmed, no leak.", thread="damp", react="memo:alice,bob"),
    m(-5, "10:05", "bob", "Samples delivered to Martin. The client wants the darker carpet after all.", key="carpet"),
    m(-5, "10:11", "ines", "Of course they do 😄 Ref 4417, I'll update the order.", reply="carpet", react="+1:bob"),
    m(-3, "13:18", "hugo", "Snag list for Martin, floor 1:\n- two sockets 10 cm too low\n- meeting room door rubs\n- paint touch-ups by the lift\n- one ceiling tile cracked", key="snags", pin=True),
    m(-3, "13:30", "karim", "Sockets are on the electrician's drawing, so that's on them. I'll write.", thread="snags", react="white_check_mark:hugo"),
    m(-2, "17:55", "hugo", "Door fixed, tile replaced. Two left.", thread="snags", react="muscle:karim,bob"),
    m(-1, "08:30", "hugo", "Roof valley at Lambert opened. Zinc is finished, we replace the whole run (about 4 m).", files=["Roof valley.jpg"], key="valley", react="grimacing:alice,camille"),
    m(-1, "08:44", "alice", "I'll tell the client today. Price?", thread="valley"),
    m(-1, "09:02", "hugo", "Roofer says 1 150 € excl. VAT, one day.", thread="valley", edited=4, react="+1:alice"),
    m(0, "07:58", "hugo", "Rain stopped. Scaffolding goes up at Dupont's neighbour side this morning, neighbours are informed.", react="sunny:karim,lea"),
],
"suppliers": [
    m(-7, "10:22", "ines", "Rossi Joinery quote for the Lambert kitchen is in. Oak fronts, dark green island.", key="rossi", files=["Joinery quote.pdf"]),
    m(-7, "10:35", "karim", "38 400 against 36 000 planned. Can we drop the second larder column?", thread="rossi"),
    m(-7, "10:49", "ines", "That saves about 1 900. I'd rather keep it and simplify the island.", thread="rossi"),
    m(-7, "11:15", "alice", "I'll put both versions to the client, with the price of each.", thread="rossi", react="+1:ines,karim"),
    m(-4, "09:33", "lea", "Reminder: Duval Glass needs a signed order before {wd+3} to keep the January slot.", react="eyes:karim,camille"),
    m(-4, "09:41", "karim", "Waiting for one dimension from site. @hugo.bernard can you confirm the opening width?", key="width"),
    m(-4, "12:07", "hugo", "3.58 m between finished reveals.", thread="width", react="pray:karim"),
    m(-1, "14:20", "ines", "Lead time for the terrazzo went from 5 to **8 weeks**. If we confirm this week we still make it.", react="scream:tom; +1:camille"),
    m(-1, "14:32", "camille", "Confirm it. The client has approved the sample.", react="white_check_mark:ines"),
],
"it-help": [
    m(-8, "09:03", "tom", "The plotter says `E-204` and blinks at me.", key="plot"),
    m(-8, "09:07", "bob", "Classic. Open the front cover, close it firmly, wait for the second beep.", thread="plot"),
    m(-8, "09:12", "tom", "It beeped twice and printed 14 copies of my test page.", thread="plot", react="joy:bob,ines,lea,camille"),
    m(-5, "13:50", "lea", "How do I get my work calendar on my phone?", key="phone"),
    m(-5, "13:58", "alice", "In the webmail: Settings › Calendar, copy the CalDAV address:\n```\nhttps://mail.example/dav/calendars/user/<you>/\n```\nThen add a CalDAV account on the phone.", thread="phone", react="pray:lea"),
    m(-5, "14:20", "lea", "Works, thank you!", thread="phone"),
    m(-2, "11:04", "camille", "Rendering PC is slow again."),
    m(-2, "11:15", "bob", "It was installing updates. Should be fine after lunch.", react="+1:camille"),
],
"lunch": [
    m(-9, "11:48", "lea", "Lunch at 12:30, the bakery on the corner or the Lebanese place?", key="l1", react="falafel:ines,karim,tom; bread:hugo"),
    m(-9, "11:55", "karim", "Lebanese. Always Lebanese.", react="+1:ines,tom"),
    m(-7, "12:01", "tom", "I brought a quiche big enough for six. Help.", react="raised_hands:lea,camille,bob,ines,alice"),
    m(-7, "12:04", "hugo", "On site until 2. Save me a corner 🥲", react="saluting_face:tom"),
    m(-5, "11:30", "ines", "Soup day at the market. Leaving at 12:15."),
    m(-5, "11:33", "alice", "Coming!", react="stew:ines"),
    m(-3, "12:20", "bob", "Whoever owns the blue box in the fridge: it has been there since the dinosaurs.", react="nauseated_face:lea,tom; joy:camille,karim,hugo"),
    m(-3, "12:26", "karim", "…that may be mine.", react="joy:bob,lea,ines"),
    m(-1, "11:52", "camille", "Pizza on the studio today, we shipped the Dupont set. Orders in this thread.", key="pizza", react="pizza:tom,ines,karim,hugo,lea,alice,bob"),
    m(-1, "11:54", "tom", "Margherita, extra basil.", thread="pizza"),
    m(-1, "11:55", "ines", "Veggie, no olives.", thread="pizza"),
    m(-1, "11:57", "hugo", "The one with everything.", thread="pizza"),
    m(-1, "12:00", "alice", "Goat cheese and honey 🍯", thread="pizza"),
    m(-1, "12:03", "lea", "Ordered. 12:45 at the door.", thread="pizza", react="+1:camille,tom"),
    m(0, "11:40", "tom", "Is it too early to talk about lunch?", react="no_good:karim; +1:lea,ines"),
    m(0, "11:44", "lea", "It is never too early.", react="100:tom"),
],
"random": [
    m(-9, "17:58", "hugo", "Whoever left the window open: a pigeon visited the meeting room. We negotiated. It left.", react="bird:lea,tom,ines; joy:camille,alice,bob,karim"),
    m(-6, "09:02", "ines", "The ficus has a new leaf. I'm unreasonably proud.", react="seedling:tom,lea,camille; clap:alice"),
    m(-6, "09:05", "tom", "I told you measuring it would help.", react="joy:ines"),
    m(-4, "08:41", "karim", "Cycled in through that. Please admire me.", react="bicyclist:hugo,bob; umbrella:lea"),
    m(-4, "08:50", "alice", "You're dripping on the A1 prints, hero.", react="joy:karim,camille,tom"),
    m(-2, "16:12", "tom", "Serious question: is a hot dog a sandwich?", key="hotdog"),
    m(-2, "16:13", "camille", "It's a corridor with walls and no roof. Not a sandwich.", thread="hotdog", react="exploding_head:tom"),
    m(-2, "16:15", "hugo", "It is structurally a U-profile.", thread="hotdog", react="joy:karim,ines,lea"),
    m(-2, "16:19", "lea", "I'm not putting this in the timesheet code list.", thread="hotdog", react="joy:tom,hugo,camille"),
    m(0, "09:30", "bob", "Found this in the archive: our first hand-drawn plan. Look at those hatches.", files=["Old hand drawing.jpg"], react="heart:camille,ines,alice; scroll:tom"),
],
"inspiration": [
    m(-8, "18:02", "ines", "Limewash tests from a small project in Lisbon. Look how the corner holds the light.", files=["Limewash study.jpg"], react="heart:camille,tom"),
    m(-5, "08:15", "camille", "Worth ten minutes: reusing roof timber as stair treads. https://example.org/journal/reclaimed-timber-stairs", react="bookmark:alice,hugo", preview=("Reclaimed timber, second life", "How a roof became a staircase, with the details that made it pass inspection.")),
    m(-5, "08:40", "hugo", "Nice, as long as someone checks the moisture first.", reply=None, react="+1:camille"),
    m(-3, "19:05", "tom", "Sketch from the train: a library that is also the guardrail.", files=["Library sketch.jpg"], key="lib", react="star_struck:ines,camille; +1:alice,karim"),
    m(-3, "19:20", "camille", "Keep this one. It could solve the Lambert landing.", thread="lib", react="tada:tom"),
],
}
