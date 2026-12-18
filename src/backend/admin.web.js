// What Caroline's dashboard calls. Every method is restricted to the site owner (and admins), and
// reads the restricted collections on the server: a visitor can never call these.
import { Permissions, webMethod } from 'wix-web-module';
import wixData from 'wix-data';
import { formatDateRange, formatLongDate, formatMoney } from 'backend/format';
import { METHOD_LABELS, OFFLINE_METHODS } from 'backend/paymentMethods';
import { cancelBookingByAdmin, recordPayment } from 'backend/payments';
import { notifyWaitlists } from 'backend/waitlistNotify';
import { BOOKINGS, PARTICIPANTS, PAYMENTS, TRIPS, getRow } from 'backend/bookingData';

const STATUS_LABELS = {
  pending_payment: 'En attente de règlement',
  deposit_paid: 'Acompte reçu',
  paid: 'Réglée',
  cancelled: 'Annulée',
  expired: 'Expirée'
};

const idOf = (value) => (value && typeof value === 'object' ? value._id : value);

function summary(booking, trip) {
  return {
    _id: booking._id,
    reference: booking.reference,
    status: booking.status,
    statusLabel: STATUS_LABELS[booking.status] || booking.status,
    tripId: idOf(booking.trip),
    tripTitle: trip ? trip.title : '',
    tripDates: trip ? formatDateRange(trip.startDate, trip.endDate || trip.startDate) : '',
    optionLabel: booking.optionLabel || '',
    participantsCount: Number(booking.participantsCount) || 0,
    leadName: booking.leadName || '',
    leadEmail: booking.leadEmail || '',
    leadPhone: booking.leadPhone || '',
    paymentMethod: booking.paymentMethod,
    methodLabel: METHOD_LABELS[booking.paymentMethod] || booking.paymentMethod || '',
    total: Number(booking.total) || 0,
    totalText: formatMoney(booking.total),
    dueNow: Number(booking.dueNow) || 0,
    amountPaid: Number(booking.amountPaid) || 0,
    amountPaidText: formatMoney(booking.amountPaid || 0),
    balanceDue: Number(booking.balanceDue) || 0,
    balanceDueText: Number(booking.balanceDue) > 0 ? formatMoney(booking.balanceDue) : '',
    balanceDueDateText: booking.balanceDueDate ? formatLongDate(booking.balanceDueDate) : '',
    holdUntilText: booking.holdUntil ? formatLongDate(booking.holdUntil) : '',
    createdAt: booking._createdDate ? new Date(booking._createdDate).toISOString() : ''
  };
}

/** The bookings table: newest first, optionally filtered by status, trip or a search text. */
export const adminListBookings = webMethod(Permissions.SiteOwner, async (filters = {}) => {
  let query = wixData.query(BOOKINGS).descending('_createdDate').limit(1000);
  if (filters.status) {
    query = query.eq('status', String(filters.status));
  }
  if (filters.tripId) {
    query = query.eq('trip', String(filters.tripId));
  }
  const [{ items }, trips] = await Promise.all([
    query.find({ suppressAuth: true }),
    wixData.query(TRIPS).limit(100).find({ suppressAuth: true })
  ]);
  const tripById = new Map(trips.items.map((trip) => [trip._id, trip]));
  const search = String(filters.search || '').trim().toLowerCase();
  return items
    .filter(
      (booking) =>
        !search ||
        [booking.reference, booking.leadName, booking.leadEmail].some((text) => String(text || '').toLowerCase().includes(search))
    )
    .map((booking) => summary(booking, tripById.get(idOf(booking.trip))));
});

/** One booking with its participants (all the details) and the payments recorded so far. */
export const adminGetBooking = webMethod(Permissions.SiteOwner, async (bookingId) => {
  const booking = await getRow(BOOKINGS, bookingId);
  if (!booking) {
    throw new Error('Réservation introuvable.');
  }
  const [trip, participants, payments] = await Promise.all([
    getRow(TRIPS, idOf(booking.trip)),
    wixData.query(PARTICIPANTS).eq('booking', booking._id).limit(50).find({ suppressAuth: true }),
    wixData
      .query(PAYMENTS)
      .eq('booking', booking._id)
      .ascending('paidAt')
      .limit(100)
      .find({ suppressAuth: true })
      .catch(() => ({ items: [] }))
  ]);
  return {
    booking: { ...summary(booking, trip), notes: booking.notes || '', insuranceName: booking.insuranceName || '', cancelReason: booking.cancelReason || '' },
    participants: participants.items,
    payments: payments.items.map((payment) => ({
      _id: payment._id,
      type: payment.type,
      method: payment.method,
      methodLabel: METHOD_LABELS[payment.method] || payment.method,
      amount: payment.amount,
      amountText: formatMoney(payment.amount),
      paidAt: payment.paidAt ? new Date(payment.paidAt).toISOString() : '',
      note: payment.note || ''
    })),
    methods: OFFLINE_METHODS.map((value) => ({ value, label: METHOD_LABELS[value] }))
  };
});

/** "Règlement reçu": Caroline saw the money arrive. */
export const adminRecordPayment = webMethod(Permissions.SiteOwner, async (request = {}) =>
  recordPayment({ bookingId: request.bookingId, amount: request.amount, method: request.method, note: request.note })
);

/** Cancels a booking and gives its places back. */
export const adminCancelBooking = webMethod(Permissions.SiteOwner, async (request = {}) => {
  const result = await cancelBookingByAdmin({ bookingId: request.bookingId, reason: request.reason });
  // People waiting for this trip may now be told.
  await notifyWaitlists().catch((error) => console.error('[admin] waitlist notice failed', (error && error.message) || error));
  return result;
});
