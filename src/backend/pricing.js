import wixData from 'wix-data';
import { addDays, dayNumber, formatLongDate, formatMoney, isFromToday } from 'backend/format';
import { getPlacesLeft, withLivePlaces } from 'backend/places';
import { getSettings } from 'backend/settings';

// All prices are worked out here, on the server. The browser only ever displays them.
const TRIPS = 'Trips';
const TRIP_OPTIONS = 'TripOptions';
const INSURANCES = 'Insurances';

export function round2(amount) {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

// A reference field comes back as the referenced item's id (or sometimes as the item).
export function refId(value) {
  return value && typeof value === 'object' ? value._id : value;
}

async function findItem(collection, id) {
  if (!id) {
    return null;
  }
  try {
    return await wixData.get(collection, id, { suppressAuth: true });
  } catch (error) {
    return null;
  }
}

/** Insurance price: a percent of the trip total, or a fixed amount per person. */
export function insuranceCost(insurance, tripTotal, participants) {
  if (!insurance) {
    return 0;
  }
  const value = Number(insurance.value) || 0;
  return insurance.type === 'percent' ? round2((tripTotal * value) / 100) : round2(value * participants);
}

/** Every insurance the customer can pick from, in display order. */
export async function loadActiveInsurances() {
  const { items } = await wixData.query(INSURANCES).eq('active', true).ascending('sortOrder').limit(20).find();
  return items;
}

/** Loads the trip, option, insurance and settings for a booking and checks they can be booked. */
export async function loadBookingContext({ tripId, optionId, insuranceId }) {
  const [trip, option, insurance, settings] = await Promise.all([
    findItem(TRIPS, tripId),
    findItem(TRIP_OPTIONS, optionId),
    findItem(INSURANCES, insuranceId),
    getSettings()
  ]);

  if (!trip || !trip.published || !isFromToday(trip.startDate)) {
    throw new Error("Ce séjour n'est plus disponible.");
  }
  if (!option || refId(option.trip) !== trip._id) {
    throw new Error("Cette formule n'est pas disponible.");
  }
  if (insuranceId && (!insurance || !insurance.active)) {
    throw new Error("Cette assurance n'est pas disponible.");
  }

  const [liveTrip] = await withLivePlaces([trip]);
  return { trip, option, insurance: insurance || null, settings, placesLeft: getPlacesLeft(liveTrip) };
}

/**
 * Price of a booking.
 *  - trip total = option price x participants
 *  - insurance = percent of the trip total, or a fixed amount per person, always paid in full now
 *  - deposit = the option's deposit amount per person if set, otherwise depositPercent of the total
 *  - booking on or after the balance due date means the whole trip is paid now
 */
export function calculateQuote({
  option,
  insurance,
  trip,
  settings,
  placesLeft,
  participants,
  paymentMode,
  today = new Date()
}) {
  if (!Number.isInteger(participants) || participants < 1) {
    throw new Error('Merci de choisir le nombre de participants.');
  }
  if (participants > settings.maxParticipantsPerBooking) {
    throw new Error(
      `Une réservation est limitée à ${settings.maxParticipantsPerBooking} participants.`
    );
  }
  if (participants > placesLeft) {
    throw new Error(
      placesLeft > 0
        ? `Il ne reste que ${placesLeft} ${placesLeft > 1 ? 'places' : 'place'}.`
        : 'Ce séjour est complet.'
    );
  }

  const unitPrice = Number(option.price);
  if (!(unitPrice > 0)) {
    throw new Error("Cette formule n'est pas disponible.");
  }

  const tripTotal = round2(unitPrice * participants);

  const insuranceAmount = insuranceCost(insurance, tripTotal, participants);

  const balanceDueDate = addDays(trip.startDate, -Number(settings.balanceDaysBefore));
  const forcedFull = dayNumber(today) >= dayNumber(balanceDueDate);
  const mode = forcedFull || paymentMode === 'full' ? 'full' : 'deposit';

  const depositPerPerson = Number(option.depositAmount) || 0;
  const deposit =
    depositPerPerson > 0
      ? Math.min(tripTotal, round2(depositPerPerson * participants))
      : round2((tripTotal * Number(settings.depositPercent)) / 100);

  const tripPaidNow = mode === 'full' ? tripTotal : deposit;
  const balanceDue = round2(tripTotal - tripPaidNow);
  const total = round2(tripTotal + insuranceAmount);
  const dueNow = round2(tripPaidNow + insuranceAmount);

  return {
    participants,
    unitPrice,
    tripTotal,
    insuranceAmount,
    total,
    paymentMode: mode,
    forcedFull,
    deposit,
    dueNow,
    balanceDue,
    balanceDueDate: balanceDue > 0 ? balanceDueDate : null,
    display: {
      tripTotal: formatMoney(tripTotal),
      insuranceAmount: formatMoney(insuranceAmount),
      total: formatMoney(total),
      dueNow: formatMoney(dueNow),
      balanceDue: formatMoney(balanceDue),
      balanceDate: balanceDue > 0 ? formatLongDate(balanceDueDate) : '',
      // What the deposit choice would look like, shown next to the "full payment" choice.
      deposit: formatMoney(deposit),
      depositBalance: formatMoney(round2(tripTotal - deposit)),
      depositBalanceDate: formatLongDate(balanceDueDate)
    }
  };
}
