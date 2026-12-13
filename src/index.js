// Appointments for Bulwark (konbi): a public link where people book a free time. The page here
// manages the types and what is booked; booking-service (konbi/infra) does the rest. See SPEC.md.
import { getApi, setApi } from './lib/host.js';
import { BookingPage } from './ui/booking-page.js';

export async function activate(api) {
  setApi(api);
  await api.ui.setPages([{ id: 'booking', title: getApi().i18n.t('page.title'), icon: 'calendar-clock', keepAlive: true }]);
}

export const slots = { 'app-page': { component: BookingPage } };
