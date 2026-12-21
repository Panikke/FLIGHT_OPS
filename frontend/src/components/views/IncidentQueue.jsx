import React, { useRef, useState } from "react";

const KIND_LABEL = {
    CREW_SICK: "CREW SICKNESS",
    LATE_REPORT: "LATE REPORT",
    WEATHER: "WX DISRUPT",
    TECH: "TECH / MEL",
    ATC_FLOW: "ATC FLOW",
    CREW_HOURS: "CREW OUT OF HOURS",
};

const DEFAULT_ESCALATION_MIN = 60;

/** Minutes until an untouched incident escalates, or null once it already has. */
function minutesToEscalation(inc, state) {
    if (inc.status !== "open" || inc.escalated || inc.requires_aircraft_decision || !inc.raised_at) return null;
    const limit = state.config?.escalation_after_min ?? DEFAULT_ESCALATION_MIN;
    const elapsed = (new Date(state.clock) - new Date(inc.raised_at)) / 60000;
    return Math.max(0, Math.round(limit - elapsed));
}

/** Blocking first, then already-escalated, then whatever burns down soonest.
 *  A live queue has to answer "what do I deal with next", not "what arrived
 *  last" — an escalating major must never sit below three resolved minors. */
function triageOrder(inc, state) {
    if (inc.status === "resolved") return [3, 0];
    if (inc.requires_aircraft_decision) return [0, 0];
    if (inc.escalated) return [1, 0];
    return [2, minutesToEscalation(inc, state) ?? 999];
}

export default function IncidentQueue({ state, onResolve, onAskAdvisor, onOpenAircraftControl }) {
    // A live queue opens on what still needs work, not on a history of it.
    const [filter, setFilter] = useState("OPEN");
    const incs = state.incidents
        .filter((i) =>
            filter === "OPEN" ? i.status === "open" : filter === "ALL" ? true : i.status === "resolved"
        )
        .sort((a, b) => {
            const [ga, ta] = triageOrder(a, state);
            const [gb, tb] = triageOrder(b, state);
            return ga - gb || ta - tb;
        });
    const blocking = state.incidents.filter((i) => i.status === "open" && i.requires_aircraft_decision);
    const exercisePaused = blocking.some((incident) => incident.id === state.first_recovery?.incident_id);

    return (
        <div className="h-full flex flex-col" data-testid="incident-queue">
            <div className="px-4 py-3 border-b border-white/10 flex items-center gap-3">
                <div>
                    <div className="label-key">INCIDENT QUEUE</div>
                    <div className="font-azeret text-lg">LIVE DISRUPTIONS</div>
                </div>
                <div className="flex-1" />
                {["OPEN", "RESOLVED", "ALL"].map((f) => (
                    <button
                        key={f}
                        data-testid={`inc-filter-${f}`}
                        className={`btn ${filter === f ? "btn-primary" : ""}`}
                        onClick={() => setFilter(f)}
                    >
                        {f}
                    </button>
                ))}
            </div>
            {blocking.length > 0 && (
                <div
                    className="px-4 py-3 border-b border-[var(--status-critical)] bg-[var(--status-critical)]/10 flex items-center gap-3 flex-wrap"
                    data-testid={exercisePaused ? "clock-paused-banner" : "aog-pressure-banner"}
                >
                    <span className="badge t-crit">{exercisePaused ? "⛔ EXERCISE CLOCK PAUSED" : "⛔ CLOCK RUNNING · AOG PRESSURE"}</span>
                    <span className="text-sm">
                        {blocking.length} grounded {blocking.length === 1 ? "aircraft is" : "aircraft are"} awaiting a decision.
                        Compare replacement tails in Aircraft Control or review cancellation in this queue.
                        {!exercisePaused && " Waiting for Maintenance can add delay to downstream flights while other rotations continue."}
                    </span>
                    <button className="btn btn-primary ml-auto" onClick={onOpenAircraftControl}>
                        ▸ OPEN AIRCRAFT CONTROL
                    </button>
                </div>
            )}
            <div className="flex-1 scroll-area">
                {incs.length === 0 && (
                    <div className="p-6 t-muted font-mono-jb text-xs" data-testid="no-incidents">
                        [SYS] No {filter.toLowerCase()} incidents.
                        {filter !== "RESOLVED" && !state.first_recovery && " Advance the clock to spawn disruptions."}
                    </div>
                )}
                {incs.map((i) => (
                    <IncidentCard
                        key={i.id}
                        inc={i}
                        state={state}
                        onResolve={onResolve}
                        onAskAdvisor={onAskAdvisor}
                        onOpenAircraftControl={onOpenAircraftControl}
                    />
                ))}
            </div>
        </div>
    );
}

const VERDICT_TONE = { OPTIMAL: "t-nominal", GOOD: "t-info", SUBOPTIMAL: "t-warn" };

function DecisionGrade({ grade }) {
    if (!grade) return null;
    return (
        <div className="mt-2 border border-white/10 px-3 py-2 font-mono-jb text-xs" data-testid="decision-grade">
            <div className={`uppercase-wide ${VERDICT_TONE[grade.verdict] || "t-sec"}`}>
                DECISION GRADE: {grade.verdict}
            </div>
            <div className="t-sec mt-1">
                YOU CHOSE {grade.player_choice === "cancel" ? "CANCEL" : grade.player_choice} · total impact $
                {grade.player_impact_usd?.toLocaleString()}
            </div>
            <div className="t-muted mt-0.5">
                BEST AVAILABLE: {grade.best_choice === "cancel" ? "CANCEL" : grade.best_choice} · $
                {grade.best_impact_usd?.toLocaleString()}
                {grade.delta_usd > 0 && ` (you cost $${grade.delta_usd.toLocaleString()} more)`}
            </div>
        </div>
    );
}

function RecoveryOptions({ inc, onResolve, onClose, pending, setPending }) {
    const [selectedAction, setSelectedAction] = useState(null);
    const [error, setError] = useState(null);
    const selected = inc.options.find((opt) => opt.action === selectedAction && opt.feasible !== false);
    const formId = `recovery-${inc.id}`;

    async function commit(event) {
        event.preventDefault();
        if (!selected || pending) return;
        setPending(true);
        setError(null);
        try {
            const result = await onResolve(inc.id, selected.action);
            if (result?.ok === false) {
                setError(result.reason || "This option is no longer available. Review the updated choices.");
            } else {
                onClose();
            }
        } catch (failure) {
            setError(failure?.message || "Could not send the decision. Try again.");
        } finally {
            setPending(false);
        }
    }

    return (
        <form id={formId} onSubmit={commit} className="mt-3 border border-white/10 bg-white/[0.025] p-3">
            <fieldset disabled={pending}>
                <legend className="font-azeret text-sm t-info">{inc.requires_aircraft_decision ? "Cancellation review" : "Recovery options"}</legend>
                <p className="mt-1 text-xs t-sec">
                    Compare the action cost, crew fatigue and passenger impact before committing.
                    {inc.options.some((opt) => opt.action === "cancel") && " Final cancellation cost can include passenger care and compensation."}
                </p>
                <div className="mt-3 grid gap-2 lg:grid-cols-2 2xl:grid-cols-3">
                    {inc.options.map((opt) => {
                        const unavailable = opt.feasible === false;
                        const active = selected?.action === opt.action;
                        return (
                            <label
                                key={opt.action}
                                className={`flex flex-col gap-2 border p-3 ${active ? "border-[var(--status-info)] bg-[var(--status-info)]/10" : "border-white/10"} ${unavailable ? "cursor-not-allowed" : "cursor-pointer hover:bg-white/5"}`}
                            >
                                <span className="flex items-start gap-2">
                                    <input
                                        type="radio"
                                        name={formId}
                                        value={opt.action}
                                        disabled={unavailable}
                                        checked={active}
                                        data-testid={`inc-act-${inc.id}-${opt.action}`}
                                        onChange={() => {
                                            setSelectedAction(opt.action);
                                            setError(null);
                                        }}
                                        className="mt-0.5 p-0 accent-[var(--status-info)]"
                                    />
                                    <span className={`text-sm font-semibold ${unavailable ? "t-sec" : ""}`}>{opt.label}</span>
                                </span>
                                {unavailable ? (
                                    <span className="text-xs t-warn" data-testid={`inc-infeasible-${inc.id}-${opt.action}`}>
                                        Unavailable · {opt.reason || "Operational constraints prevent this action."}
                                    </span>
                                ) : (
                                    <>
                                        {opt.detail && <span className="text-xs t-sec">{opt.detail}</span>}
                                        <span className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-white/10 pt-2 font-mono-jb text-xs">
                                            <span className="t-info">${(opt.cost_usd ?? 0).toLocaleString("en-US")} action cost</span>
                                            {opt.fatigue > 0 && <span className="t-warn">+{opt.fatigue} fatigue index</span>}
                                            {opt.pax_disrupt && opt.action !== "cancel" && <span className="t-warn">Passenger disruption</span>}
                                        </span>
                                    </>
                                )}
                            </label>
                        );
                    })}
                </div>
            </fieldset>
            {error && <p className="mt-2 text-xs t-crit" role="alert">{error}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
                <button
                    type="submit"
                    className={`btn ${selected?.action === "cancel" ? "btn-danger" : "btn-primary"}`}
                    disabled={!selected || pending}
                    data-testid={`inc-commit-${inc.id}`}
                >
                    {pending ? "Sending decision…" : selected ? `Commit · ${selected.label}` : "Commit decision"}
                </button>
                <button type="button" className="btn" disabled={pending} onClick={onClose} data-testid={`inc-cancel-${inc.id}`}>
                    Close review
                </button>
            </div>
        </form>
    );
}

function IncidentCard({ inc, state, onResolve, onAskAdvisor, onOpenAircraftControl }) {
    const [picking, setPicking] = useState(false);
    const [pending, setPending] = useState(false);
    const reviewButton = useRef(null);
    const tone =
        inc.severity === "major"
            ? "border-l-[var(--status-critical)]"
            : "border-l-[var(--status-info)]";
    const flight = state.flights.find((f) => f.id === inc.flight_id);
    const toEscalation = minutesToEscalation(inc, state);
    const exerciseIncident = inc.id === state.first_recovery?.incident_id;
    return (
        <div className={`border-b border-white/[0.06] border-l-4 ${tone} px-4 py-3`} data-testid={`incident-${inc.id}`}>
            <div className="flex items-center gap-3 flex-wrap">
                <span className="badge t-info">{inc.id}</span>
                <span className="font-azeret t-info">{KIND_LABEL[inc.type] || inc.type}</span>
                <span className={`badge ${inc.severity === "major" ? "t-crit" : "t-sec"}`}>
                    {inc.severity.toUpperCase()}
                </span>
                {inc.escalated && (
                    <span className="badge t-crit" data-testid={`incident-escalated-${inc.id}`} title={inc.escalation_note}>
                        ESCALATED
                    </span>
                )}
                {inc.delay_code && (
                    <span className="badge t-muted" title="IATA standard delay code">
                        DLY {inc.delay_code}
                    </span>
                )}
                <span className="uppercase-wide t-sec">
                    {inc.flight_callsign} {flight ? `${flight.origin}→${flight.destination}` : ""}
                </span>
                <span className="uppercase-wide t-muted ml-auto">
                    {inc.reported_by ? `${inc.reported_by} · ` : ""}RAISED {inc.raised_at?.slice(11, 16)}Z
                </span>
                {toEscalation !== null && (
                    <span
                        className={`badge ${
                            toEscalation <= 10 ? "t-crit" : toEscalation <= 30 ? "t-warn" : "t-muted"
                        }`}
                        data-testid={`incident-fuse-${inc.id}`}
                        title={`Left unattended this escalates to MAJOR and adds ${
                            state.config?.escalation_extra_delay_min ?? 30
                        }min of delay.`}
                    >
                        ⏱ ESCALATES IN {toEscalation}M
                    </span>
                )}
                <span
                    className={`badge ${inc.status === "open" ? "t-warn" : "t-nominal"}`}
                    data-testid={`incident-status-${inc.id}`}
                >
                    {inc.status.toUpperCase()}
                </span>
            </div>
            <div className="mt-2 text-sm">{inc.description}</div>
            {inc.escalation_note && (
                <div className="mt-1 font-mono-jb text-xs t-crit">{inc.escalation_note}</div>
            )}
            {inc.affected_crew_name && (
                <div className="mt-1 font-mono-jb text-xs t-crit">
                    AFFECTED: {inc.affected_crew_id} {inc.affected_crew_name}
                </div>
            )}
            {inc.replacement_crew_name && (
                <div className="mt-1 font-mono-jb text-xs t-nominal">
                    REPLACED BY: {inc.replacement_crew_id} {inc.replacement_crew_name}
                </div>
            )}
            {inc.resolution && (
                <div className="mt-1 font-mono-jb text-xs t-nominal">
                    RESOLVED VIA: {inc.resolution_label}
                </div>
            )}
            {inc.resolution_note && (
                <div className="mt-1 font-mono-jb text-xs t-warn">{inc.resolution_note}</div>
            )}
            {inc.decision_grade && <DecisionGrade grade={inc.decision_grade} />}
            {inc.status === "open" && inc.requires_aircraft_decision && (
                <div className="mt-2 font-mono-jb text-xs t-crit" data-testid={`aircraft-decision-hint-${inc.id}`}>
                    {exerciseIncident
                        ? "Tail grounded. Assign a serviceable replacement or cancel the affected sectors to resume the exercise clock."
                        : "Tail grounded and unavailable for MEL deferral. Compare serviceable replacements, review cancellation, or let the clock run while Maintenance works."}
                </div>
            )}
            {inc.status === "open" && (
                <div className="mt-3 flex flex-wrap gap-2 items-center">
                    {inc.requires_aircraft_decision && (
                        <button
                            data-testid={`inc-open-ac-${inc.id}`}
                            className="btn btn-primary"
                            onClick={onOpenAircraftControl}
                        >
                            Compare replacement tails
                        </button>
                    )}
                    <button
                        ref={reviewButton}
                        data-testid={`inc-pick-${inc.id}`}
                        className={`btn ${inc.requires_aircraft_decision ? "" : "btn-primary"}`}
                        onClick={() => setPicking((open) => !open)}
                        aria-expanded={picking}
                        aria-controls={picking ? `recovery-${inc.id}` : undefined}
                        disabled={pending}
                    >
                        {inc.requires_aircraft_decision ? "Review cancellation" : "Compare recovery options"}
                    </button>
                    <button
                        data-testid={`inc-advisor-${inc.id}`}
                        className="btn"
                        onClick={() => onAskAdvisor(inc.id)}
                    >
                        ASK ADVISOR
                    </button>
                </div>
            )}
            {inc.status === "open" && picking && (
                <RecoveryOptions
                    inc={inc}
                    onResolve={onResolve}
                    onClose={() => {
                        setPicking(false);
                        reviewButton.current?.focus();
                    }}
                    pending={pending}
                    setPending={setPending}
                />
            )}
        </div>
    );
}
