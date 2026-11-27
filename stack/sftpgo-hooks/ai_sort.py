"""Automatic mail sorting (wiki decision 52): the local model puts one label on each new
email, from a fixed list. Labels only: nothing is moved, read, deleted or answered."""
import re
import ai_drafts

# id -> (label, palette colour). The id is the IMAP/JMAP keyword "$label:<id>".
CATEGORIES = {
    "action-needed": ("Action needed", "red-light"),
    "invoices": ("Invoices", "amber-light"),
    "clients": ("Clients", "blue-light"),
    "newsletters": ("Newsletters", "purple-light"),
    "notifications": ("Notifications", "gray-light"),
    "personal": ("Personal", "green-light"),
}
SCHEMA = {"type": "object", "properties": {
    "category": {"type": "string", "enum": list(CATEGORIES) + ["none"]}}, "required": ["category"]}
PROMPT = ("You sort one email into exactly one category. Answer in JSON.\n"
          "- invoices: an invoice, a bill, a receipt, a payment request or reminder\n"
          "- newsletters: marketing, promotions, news digests, anything with 'unsubscribe'\n"
          "- notifications: automatic messages from a service or app (alerts, sign-ins, deliveries, reports)\n"
          "- action-needed: a person asks the reader to do, send, check, answer or decide something\n"
          "- clients: a customer or supplier writing about work, without a request to act\n"
          "- personal: friends, family, private life\n"
          "- none: none of these fits\n"
          "Prefer invoices, newsletters and notifications when they fit, even if they ask to act.")
NO_REPLY = re.compile(r"(no-?reply|do-?not-?reply|notifications?@|mailer-daemon|bounce)", re.I)

def classify(email):
    """email: {subject, from, text, list_unsubscribe: bool} -> a category id or None."""
    if email.get("list_unsubscribe"): return "newsletters"            # the header says it all
    text = re.sub(r"\s+", " ", email.get("text") or "")[:2000]
    hint = " (automatic sender)" if NO_REPLY.search(email.get("from") or "") else ""
    out = ai_drafts._chat(PROMPT, f"From: {email.get('from','')}{hint}\nSubject: {email.get('subject','')}\n\n{text}", SCHEMA, timeout=120)
    c = out.get("category")
    return c if c in CATEGORIES else None
