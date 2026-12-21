import React from "react";
import { ArrowRight, Plane, RotateCcw } from "lucide-react";

const dollars = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
});

export default function RecoveryBrief({ incident, flights, view, onSelect, onDebrief, onRetry, onMenu }) {
    const flight = flights.find((sector) => sector.id === incident.flight_id);
    const rotation = flight ? flights.filter((sector) => sector.pairing_id === flight.pairing_id) : [];
    const closed = incident.status === "resolved";
    const debrief = view === "debrief";
    const cancelled = rotation.filter((sector) => sector.status === "cancelled");
    const bookings = rotation.reduce((sum, sector) => sum + sector.pax_count, 0);
    const cancelledBookings = cancelled.reduce((sum, sector) => sum + sector.pax_count, 0);
    const grade = incident.decision_grade;

    if (debrief) {
        return (
            <main className="flex-1 overflow-auto bg-[#091019] p-5 sm:p-10" data-testid="recovery-debrief">
                <div className="max-w-4xl mx-auto">
                    <p className="label-key t-info">First Recovery · Debrief</p>
                    <h1 className="font-azeret mt-3 text-3xl sm:text-4xl font-semibold">
                        {cancelled.length ? "Rotation cancelled" : "Rotation preserved"}
                    </h1>
                    <p className="t-sec mt-4">{incident.resolution_label}</p>
                    <dl className="my-7 grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div className="panel p-4">
                            <dt className="label-key">Sectors retained</dt>
                            <dd className="kpi-num text-3xl t-info mt-2">{rotation.length - cancelled.length} / {rotation.length}</dd>
                        </div>
                        <div className="panel p-4">
                            <dt className="label-key">Bookings on cancelled sectors</dt>
                            <dd className="kpi-num text-3xl mt-2">{cancelledBookings} / {bookings}</dd>
                        </div>
                        {grade && (
                            <div className="panel p-4">
                                <dt className="label-key">Modeled decision impact</dt>
                                <dd className="kpi-num text-3xl mt-2">{dollars.format(grade.player_impact_usd)}</dd>
                            </div>
                        )}
                    </dl>
                    {grade && (
                        <p className="t-sec max-w-2xl">
                            The simulator rates this decision <strong className="t-info">{grade.verdict.toLowerCase()}</strong>.
                            {" "}Its lowest modeled impact was {dollars.format(grade.best_impact_usd)} ({grade.best_choice}).
                        </p>
                    )}
                    <div className="mt-7 flex flex-wrap gap-3">
                        <button type="button" className="btn btn-primary inline-flex items-center gap-2" onClick={onRetry}>
                            <RotateCcw size={14} aria-hidden="true" /> Retry scenario
                        </button>
                        <button type="button" className="btn" onClick={onMenu}>Choose assignment</button>
                    </div>
                </div>
            </main>
        );
    }

    return (
        <section
            className="shrink-0 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-[#365165] bg-[#101e29] px-4 py-3"
            aria-label="First Recovery objective"
            data-testid="recovery-brief"
        >
            <div className="min-w-0">
                <p className="label-key t-info flex items-center gap-2">
                    <Plane size={14} aria-hidden="true" />
                    First Recovery · {closed ? "Decision recorded" : "Decision pending"}
                </p>
                <p className="mt-1 text-sm text-slate-100" aria-live="polite">
                    {closed
                        ? incident.resolution_label
                        : `${incident.grounded_reg} is grounded. Find a spare or cancel the rotation.`}
                </p>
                {!closed && flight && (
                    <p className="text-xs text-slate-300 mt-1">
                        {flight.callsign} · {flight.origin} to {flight.destination} · {flight.std.slice(11, 16)}Z scheduled
                    </p>
                )}
            </div>
            {!closed && view === "aircraft" && (
                <p className="text-xs text-slate-300">Choose Reassign on the grounded rotation to check available aircraft.</p>
            )}
            {!closed && view !== "aircraft" && (
                <button type="button" className="btn btn-primary inline-flex items-center gap-2" onClick={() => onSelect("aircraft")}>
                    Aircraft Control <ArrowRight size={14} aria-hidden="true" />
                </button>
            )}
            {closed && (
                <button type="button" className="btn btn-primary inline-flex items-center gap-2" onClick={onDebrief}>
                    View debrief <ArrowRight size={14} aria-hidden="true" />
                </button>
            )}
        </section>
    );
}
