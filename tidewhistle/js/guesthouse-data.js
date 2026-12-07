/**
 * The workspace's spaces, extras, fees, house rules and existing bookings.
 *
 * Prices are whole US cents. policies.html shows the same fees and
 * cancellation tiers to visitors, so change both together.
 */
export class GuesthouseData {
  /** The spaces. The weekend rate is for Friday and Saturday. */
  static ROOMS = [
    {
      id: "harbor-view",
      name: "Harbor View Desks",
      seating: "2 hot desks",
      maxSeats: 2,
      dailyRate: 14500,
      weekendRate: 17500,
      amenities: ["Bay window over the harbor", "Standing desks", "Whiteboard"],
      accessibility: "Second floor, up 22 stairs. There is no elevator.",
      petFriendly: false,
    },
    {
      id: "lantern",
      name: "Lantern Focus Room",
      seating: "Seats 3 around a shared table",
      maxSeats: 3,
      dailyRate: 12500,
      weekendRate: 15000,
      amenities: ["Skylight under the eaves", "Quiet zone, no calls", "Shared table for three"],
      accessibility: "Top floor, up two flights of stairs, with low beams.",
      petFriendly: false,
    },
    {
      id: "garden",
      name: "Garden Interview Room",
      seating: "Seats 2, face to face",
      maxSeats: 2,
      dailyRate: 13500,
      weekendRate: 16000,
      amenities: ["Private patio", "Accessible toilet nearby", "Own door to the garden"],
      accessibility: "Ground floor, step-free from the side gate.",
      petFriendly: true,
    },
    {
      id: "net-loft",
      name: "Net Loft Meeting Room",
      seating: "Seats 4 around a board table",
      maxSeats: 4,
      dailyRate: 21000,
      weekendRate: 25000,
      amenities: ["Separate sitting area", "Kitchenette", "Large screen for video calls"],
      accessibility: "First floor, up 14 stairs. There is no elevator.",
      petFriendly: false,
    },
  ];

  /** Extras. Each price is per "person per day", per "day" or per "booking". */
  static EXTRAS = [
    {
      id: "breakfast",
      name: "Coffee and pastries",
      price: 1400,
      per: "person per day",
    },
    {
      id: "parking",
      name: "Parking space",
      price: 1000,
      per: "day",
    },
    {
      id: "late-checkout",
      name: "Late finish until 7 pm",
      price: 2500,
      per: "booking",
    },
  ];

  /** The cleaning fee, once per booking. */
  static CLEANING_FEE = 3000;

  /** The Marrow Point workspace levy, per person per day. */
  static WORKSPACE_LEVY = 250;

  /** Bookings that include a Saturday need at least this many days. */
  static SATURDAY_MIN_DAYS = 2;

  /** The longest booking visitors can make online. */
  static MAX_DAYS = 14;

  /**
   * Cancellation tiers, checked in order. A tier applies when the first day is at
   * least minDays away. feeShare is the part of the space charge we keep.
   */
  static CANCELLATION_TIERS = [
    {
      minDays: 7,
      feeShare: 0,
      rule: "7 or more days before your booking starts: free",
    },
    {
      minDays: 2,
      feeShare: 0.5,
      rule: "2 to 6 days before your booking starts: 50% of the space charge",
    },
    {
      minDays: 0,
      feeShare: 1,
      rule: "the day before or the day your booking starts: the full space charge",
    },
  ];

  /** Arrival times visitors can choose. The workspace opens at 8 am. */
  static ARRIVAL_TIMES = ["8 am to 10 am", "10 am to 12 pm", "12 pm to 2 pm", "After 2 pm"];

  /**
   * Bookings other visitors have made. daysFromToday is the number of days from
   * today to the first day, so the bookings move with the date.
   */
  static EXISTING_BOOKINGS = [
    {
      code: "TW-7KQ2",
      roomId: "harbor-view",
      firstName: "Iris",
      lastName: "Pell",
      daysFromToday: 0,
      days: 3,
      guests: 2,
    },
    {
      code: "TW-M3XD",
      roomId: "garden",
      firstName: "Tomas",
      lastName: "Reyes",
      daysFromToday: 1,
      days: 4,
      guests: 2,
    },
    {
      code: "TW-C8VN",
      roomId: "lantern",
      firstName: "Ada",
      lastName: "Marsh",
      daysFromToday: 2,
      days: 2,
      guests: 3,
    },
    {
      code: "TW-9PLF",
      roomId: "net-loft",
      firstName: "June",
      lastName: "Okoro",
      daysFromToday: 2,
      days: 4,
      guests: 4,
    },
    {
      code: "TW-R2TB",
      roomId: "harbor-view",
      firstName: "Leo",
      lastName: "Fenn",
      daysFromToday: 6,
      days: 4,
      guests: 2,
    },
    {
      code: "TW-W6HJ",
      roomId: "garden",
      firstName: "Mina",
      lastName: "Castell",
      daysFromToday: 9,
      days: 7,
      guests: 1,
    },
    {
      code: "TW-4DZS",
      roomId: "lantern",
      firstName: "Noel",
      lastName: "Ashby",
      daysFromToday: 11,
      days: 3,
      guests: 2,
    },
    {
      code: "TW-K5GY",
      roomId: "net-loft",
      firstName: "Ruth",
      lastName: "Delacroix",
      daysFromToday: 15,
      days: 6,
      guests: 3,
    },
    {
      code: "TW-P7NE",
      roomId: "harbor-view",
      firstName: "Sam",
      lastName: "Whitlow",
      daysFromToday: 19,
      days: 2,
      guests: 2,
    },
    {
      code: "TW-B3QA",
      roomId: "garden",
      firstName: "Ola",
      lastName: "Brennan",
      daysFromToday: 27,
      days: 10,
      guests: 2,
    },
    {
      code: "TW-H8WD",
      roomId: "harbor-view",
      firstName: "Cora",
      lastName: "Baptiste",
      daysFromToday: 33,
      days: 5,
      guests: 2,
    },
    {
      code: "TW-F2RU",
      roomId: "lantern",
      firstName: "Bea",
      lastName: "Laurent",
      daysFromToday: 41,
      days: 6,
      guests: 2,
    },
    {
      code: "TW-T9MC",
      roomId: "net-loft",
      firstName: "Hal",
      lastName: "Quint",
      daysFromToday: 48,
      days: 3,
      guests: 4,
    },
  ];

  /**
   * Find a space or an extra by its id.
   *
   * :param list: ROOMS or EXTRAS
   * :param id: the id to look for
   * :return: the matching item, or null
   */
  static findById(list, id) {
    for (const item of list) {
      if (item.id === id) return item;
    }
    return null;
  }
}
