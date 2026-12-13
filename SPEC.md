# Appointments: specification

## Parts
- **This plugin** (`booking`): the page "Appointments", inside the calendar (`calendar: true`,
  opened from the calendar's sidebar; on a phone, in its drawer). Its requests go through Bulwark's plugin
  proxy with a key provisioned per person (`booking/service`).
- **booking-service** (konbi/infra `stack/booking-service`): types, links and bookings (one JSON
  file, in the backup), the public pages `https://meet.<domain>/rdv/…` (the meeting server's address), calendars and mail.

## Rules
- A link is `/rdv/<username>-<8 random hex>`; "New link" replaces it.
- A type: title, 15–120 min, weekdays, one or two ranges of hours in the owner's time zone,
  a video meeting or a place. At most 8.
- Offered: starts inside the hours, 4 hours to 30 days ahead, that touch nothing busy in any of
  the owner's calendars (`Principal/getAvailability`; no event is read).
- Booking writes the event in the default calendar and mails both sides an .ics. The guest's mail
  carries nothing they typed. Guests wait in the meeting until the owner opens it (Join).
- Cancelling (guest's link, or the page) removes the event and mails both. Deleting the event in
  the calendar frees the time but tells nobody: cancel from this page.
- Limits: 3 appointments ahead per address and person, 20 a day per person, 8 bookings an hour
  and 60 pages a minute per visitor address; a hidden field catches simple robots.

## Access
`booking@<domain>` has Stalwart's `impersonate`: the service can open any mailbox. The code only
asks busy times and creates or removes appointment events. The public port serves only the pages.

## Not in this version
Breaks between appointments, holidays, several hosts, rescheduling, reminders, the guest's time zone.
