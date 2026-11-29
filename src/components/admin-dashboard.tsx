import Link from "next/link";
import { ArrowRight, CalendarDays } from "lucide-react";
import type { AdminOverview } from "@/lib/admin-overview";
import styles from "./admin-dashboard.module.css";

const number = new Intl.NumberFormat("en-IN");
const eventDate = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const dayLabel = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export function AdminDashboard({ data }: { data: AdminOverview }) {
  const { startDate, endDate } = data;
  const range = startDate && endDate
    ? eventDate.formatRange(new Date(`${startDate}T12:00:00Z`), new Date(`${endDate}T12:00:00Z`))
    : "Dates to be announced";

  return (
    <div className={styles.overview}>
      <header className={styles.header}>
        <h1 className="serif">Event overview</h1>
        <p>{data.eventName}</p>
        <span className={styles.date}><CalendarDays size={16} aria-hidden="true" />{range}</span>
      </header>

      <div className={styles.panels}>
        <section className={`${styles.panel} ${styles.registration}`} aria-labelledby="registration-title">
          <div className={styles.panelHead}>
            <h2 id="registration-title">Registration</h2>
            <span className={styles.status} data-open={data.registrationStatus === "Open"}>{data.registrationStatus}</span>
          </div>
          <div className={styles.capacity}>
            <strong>{number.format(data.confirmed)}</strong>
            <span>confirmed attendees</span>
            <progress aria-label="Registration capacity used" value={data.confirmed} max={data.capacity} />
            <div className={styles.capacityLabels}>
              <span><b>{number.format(data.available)}</b> places left</span>
              <span>{number.format(data.capacity)} total</span>
            </div>
          </div>
          <Link className={styles.footerLink} href="/admin/registrations">View registrations <ArrowRight size={16} aria-hidden="true" /></Link>
        </section>

        <section className={styles.panel} aria-labelledby="attendance-title">
          <div className={styles.panelHead}><h2 id="attendance-title">Attendance by day</h2></div>
          {data.days.length > 0 ? (
            <table className={styles.table} aria-labelledby="attendance-title">
              <thead><tr><th scope="col">Event day</th><th scope="col">Scheduled</th><th scope="col">Checked in</th></tr></thead>
              <tbody>{data.days.map((day) => (
                <tr key={day.date}>
                  <th scope="row"><time dateTime={day.date}>{dayLabel.format(new Date(`${day.date}T12:00:00Z`))}</time>{day.today && <small>Today</small>}</th>
                  <td>{number.format(day.scheduled)}</td>
                  <td>{number.format(day.checkedIn)}</td>
                </tr>
              ))}</tbody>
            </table>
          ) : <p className={styles.empty}>Set the event dates in <Link href="/admin/settings">Event settings</Link> to see daily attendance.</p>}
          <Link className={styles.footerLink} href="/admin/attendance">View attendance <ArrowRight size={16} aria-hidden="true" /></Link>
        </section>
      </div>
    </div>
  );
}
