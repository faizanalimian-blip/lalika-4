// Offline payments, recorded by Caroline from her dashboard once the money has arrived.
// The online payment (Systempay) will call the same recordPayment from its server notification,
// which is the only thing that may mark an online payment as received.
import wixData from 'wix-data';
import { round2 } from 'backend/pricing';
import { OFFLINE_METHODS } from 'backend/paymentMethods';
import { getPlacesLeft, syncPlacesBooked, withLivePlaces } from 'backend/places';
import { sendPaymentReceivedEmail } from 'backend/emails';
import { BOOKINGS, PAYMENTS, TRIPS, getLead, getRow, updateBooking } from 'backend/bookingData';

const CENT = 0.005;

// Statuses that still wait for money. An "expired" booking can be reopened if its places are still free.
const OPEN_STATUSES = ['pending_payment', 'deposit_paid'];

/**
 * Records money received for a booking and moves the booking along:
 *  pending_payment -> deposit_paid (what is due now is covered) -> paid (everything is covered).
 * Returns the new state. Throws a French message for anything Caroline can fix (amount, status).
 */
export async function recordPayment({ bookingId, amount, method, note = '' }) {
  const booking = await getRow(BOOKINGS, bookingId);
  if (!booking) {
    throw new Error('Réservation introuvable.');
  }
  if (!OFFLINE_METHODS.includes(method)) {
    throw new Error('Merci de choisir le mode de règlement.');
  }
  const received = round2(Number(amount));
  if (!(received > 0)) {
    throw new Error('Merci de saisir un montant supérieur à 0.');
  }

  const trip = await getRow(TRIPS, booking.trip);
  if (!trip) {
    throw new Error('Séjour introuvable.');
  }

  const reopening = booking.status === 'expired';
  if (!OPEN_STATUSES.includes(booking.status) && !reopening) {
    throw new Error(
      booking.status === 'paid' ? 'Cette réservation est déjà réglée en totalité.' : "Cette réservation est annulée : elle n'attend plus de règlement."
    );
  }
  if (reopening) {
    const [live] = await withLivePlaces([trip]);
    if (getPlacesLeft(live) < Number(booking.participantsCount)) {
      throw new Error(
        "Le délai de cette réservation est dépassé et il ne reste pas assez de places : le règlement reçu doit être remboursé."
      );
    }
  }

  const total = Number(booking.total) || 0;
  const dueNow = Number(booking.dueNow) || 0;
  const paidBefore = Number(booking.amountPaid) || 0;
  const stillToPay = round2(total - paidBefore);
  if (received > stillToPay + CENT) {
    throw new Error(`Le montant dépasse ce qu'il reste à régler (${stillToPay.toFixed(2).replace('.', ',')} €).`);
  }

  const paidAfter = round2(paidBefore + received);
  let status = 'pending_payment';
  if (paidAfter >= total - CENT) {
    status = 'paid';
  } else if (paidAfter >= dueNow - CENT) {
    status = 'deposit_paid';
  }
  let type = 'deposit';
  if (paidBefore >= dueNow - CENT && paidBefore > 0) {
    type = 'balance';
  } else if (status === 'paid' && paidBefore === 0) {
    type = 'full';
  }

  const payment = await wixData.insert(
    PAYMENTS,
    { booking: booking._id, type, method, amount: received, status: 'received', paidAt: new Date(), note: String(note || '').trim().slice(0, 500) },
    { suppressAuth: true }
  );

  const changes = {
    amountPaid: paidAfter,
    balanceDue: round2(Math.max(0, total - Math.max(paidAfter, dueNow))),
    status
  };
  if (reopening) {
    changes.cancelReason = '';
  }
  let updated;
  try {
    updated = await updateBooking(booking, changes);
  } catch (error) {
    // Do not leave a payment that the booking does not know about.
    await wixData.remove(PAYMENTS, payment._id, { suppressAuth: true }).catch(() => {});
    throw error;
  }

  await syncPlacesBooked(booking.trip);

  const lead = await getLead(updated);
  await sendPaymentReceivedEmail({ booking: updated, trip, lead, amount: received, method });

  return { status, type, amountPaid: paidAfter, balanceDue: changes.balanceDue, reopened: reopening };
}

/** Cancels a booking from the dashboard. Refunds and cancellation fees stay manual. */
export async function cancelBookingByAdmin({ bookingId, reason }) {
  const booking = await getRow(BOOKINGS, bookingId);
  if (!booking) {
    throw new Error('Réservation introuvable.');
  }
  if (booking.status === 'cancelled' || booking.status === 'expired') {
    throw new Error('Cette réservation est déjà annulée.');
  }
  await updateBooking(booking, { status: 'cancelled', cancelReason: String(reason || '').trim().slice(0, 300) || 'admin' });
  // The places go back to the trip at once.
  await syncPlacesBooked(booking.trip);
  return { status: 'cancelled' };
}
