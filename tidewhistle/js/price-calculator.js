import { Calendar } from "./calendar.js";
import { GuesthouseData } from "./guesthouse-data.js";

/**
 * Prices a booking as itemized lines: space days, extras, the cleaning fee and
 * the workspace levy. Amounts are whole US cents.
 */
export class PriceCalculator {
  /** Formats dollar amounts such as "$145.00". */
  static DOLLARS = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  });

  /**
   * Price a booking in a space. The booking must already follow the booking rules.
   *
   * :param room: the space
   * :param stay: start date, end date, guests and extra ids
   * :return: days, weekend days, space charge, itemized lines and total
   */
  static quote(room, stay) {
    let days = 0;
    let weekendDays = 0;
    for (let day = stay.checkIn; day < stay.checkOut; day = Calendar.addDays(day, 1)) {
      days += 1;
      // Friday (5) and Saturday (6) use the weekend rate.
      if (Calendar.toDate(day).getUTCDay() >= 5) weekendDays += 1;
    }
    const weekdays = days - weekendDays;
    const lines = [];
    if (weekdays > 0) {
      lines.push(PriceCalculator.line("Weekdays", "day", room.dailyRate, weekdays, 0));
    }
    if (weekendDays > 0) {
      lines.push(PriceCalculator.line("Weekend days", "day", room.weekendRate, weekendDays, 0));
    }
    for (const extra of GuesthouseData.EXTRAS) {
      if (stay.extras.includes(extra.id)) {
        lines.push(PriceCalculator.line(extra.name, extra.per, extra.price, days, stay.guests));
      }
    }
    lines.push(PriceCalculator.line("Cleaning fee", "booking", GuesthouseData.CLEANING_FEE, days, stay.guests));
    lines.push(PriceCalculator.line("Workspace levy", "person per day", GuesthouseData.WORKSPACE_LEVY, days, stay.guests));
    let total = 0;
    for (const line of lines) total += line.amount;
    return {
      days: days,
      weekendDays: weekendDays,
      spaceCharge: weekdays * room.dailyRate + weekendDays * room.weekendRate,
      lines: lines,
      total: total,
    };
  }

  /**
   * Price one line of a quote, with a detail such as "2 people × 3 days × $14.00".
   *
   * :param label: what the line is for
   * :param per: "person per day", "day" or "booking"
   * :param price: the price per unit in cents
   * :param days: the days the line covers
   * :param guests: the number of people
   * :return: the line's label, detail and amount
   */
  static line(label, per, price, days, guests) {
    const each = PriceCalculator.money(price);
    let units = 1;
    let detail = "per booking";
    if (per === "day") {
      units = days;
      detail = `${PriceCalculator.count(days, "day")} × ${each}`;
    } else if (per === "person per day") {
      units = guests * days;
      detail = `${PriceCalculator.count(guests, "person")} × ${PriceCalculator.count(days, "day")} × ${each}`;
    }
    return {
      label: label,
      detail: detail,
      amount: units * price,
    };
  }

  /**
   * Write a number with its noun, such as "1 day" or "3 people".
   *
   * :param count: the number
   * :param noun: the singular noun
   * :return: the number and noun
   */
  static count(count, noun) {
    if (count === 1) return `${count} ${noun}`;
    const plurals = { person: "people" };
    return `${count} ${plurals[noun] || `${noun}s`}`;
  }

  /**
   * Format cents as US dollars, such as "$145.00".
   *
   * :param cents: the amount in cents
   * :return: the formatted amount
   */
  static money(cents) {
    return PriceCalculator.DOLLARS.format(cents / 100);
  }
}
