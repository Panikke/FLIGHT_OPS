import React, { useEffect, useState, useCallback, useMemo, useRef } from "react";
import "@/App.css";
import { api } from "./api";
import BootScreen from "./components/BootScreen";
import HeaderBar from "./components/HeaderBar";
import Sidebar from "./components/Sidebar";
import RosterBoard from "./components/views/RosterBoard";
import AircraftControl from "./components/views/AircraftControl";
import FlightTimeline from "./components/views/FlightTimeline";
import IncidentQueue from "./components/views/IncidentQueue";
import CrewPanel from "./components/views/CrewPanel";
import CrewRoster from "./components/views/CrewRoster";
import AdvisorPanel from "./components/views/AdvisorPanel";
import RegsHelp from "./components/views/RegsHelp";
import Debrief from "./components/views/Debrief";
import AssignModal from "./components/AssignModal";
import CascadeStrip from "./components/CascadeStrip";
import useHotkeys from "./lib/useHotkeys";
import { NAV } from "./components/Sidebar";
import ProblemMonitor from "./components/ProblemMonitor";
import CrewDisposition from "./components/views/CrewDisposition";
import LiveOcc from "./components/views/LiveOcc";
import FlightAssignmentDesk from "./components/views/FlightAssignmentDesk";
import RecoveryBrief from "./components/RecoveryBrief";

const STORAGE_KEY = "egw_occ_game_id";
const SAVE_MISSING = "The previous duty could not be found. You can start a new duty.";
const SAVE_UNAVAILABLE = "Could not load your saved duty. Try Resume campaign again.";

function savedGameId() {
    try {
        return localStorage.getItem(STORAGE_KEY);
    } catch {
        return null;
    }
}

function rememberGame(id) {
    try {
        if (id) localStorage.setItem(STORAGE_KEY, id);
        else localStorage.removeItem(STORAGE_KEY);
    } catch {
        // The current duty can still be played with browser storage disabled.
    }
}

function initialView(game) {
    if (game.phase === "DEBRIEF") return "debrief";
    if (game.phase === "OPS") return game.first_recovery ? "incidents" : "live-occ";
    return game.is_planner_mode ? "calendar" : "roster";
}

function App() {
    const [state, setState] = useState(null);
    const [view, setView] = useState("roster");
    const [loading, setLoading] = useState(false);
    const [restoring, setRestoring] = useState(() => Boolean(savedGameId()));
    const [menuError, setMenuError] = useState("");
    const [assignTarget, setAssignTarget] = useState(null);
    const [ticking, setTicking] = useState(false);
    const [advisorBusy, setAdvisorBusy] = useState(false);
    const [advisorLast, setAdvisorLast] = useState(null);
    const [toast, setToast] = useState(null);
    const [playing, setPlaying] = useState(false);
    const [speed, setSpeed] = useState(2); // 1=1×, 2=2×, 3=5×, 4=15×
    const [nextDayBusy, setNextDayBusy] = useState(false);
    const tickInFlight = useRef(false);

    // Restore prior session if exists
    useEffect(() => {
        const id = savedGameId();
        if (!id) return;
        let active = true;
        api.getState(id)
            .then((game) => {
                if (!active) return;
                setState(game);
                setView(initialView(game));
            })
            .catch((error) => {
                if (!active) return;
                const missing = error.response?.status === 404;
                if (missing) rememberGame(null);
                setMenuError(missing ? SAVE_MISSING : SAVE_UNAVAILABLE);
            })
            .finally(() => {
                if (active) setRestoring(false);
            });
        return () => { active = false; };
    }, []);

    useEffect(() => {
        if (!toast) return;
        const t = setTimeout(() => setToast(null), 4500);
        return () => clearTimeout(t);
    }, [toast]);

    const refresh = useCallback(async () => {
        if (!state?.id) return;
        const s = await api.getState(state.id);
        setState(s);
    }, [state?.id]);

    async function startNew(scenario = "free_play") {
        setLoading(true);
        setMenuError("");
        try {
            const s = await api.newGame(scenario);
            rememberGame(s.id);
            setState(s);
            setView(initialView(s));
        } catch {
            setMenuError("Could not start duty. Check that the game server is running and try again.");
        } finally {
            setLoading(false);
        }
    }

    async function tick(minutes) {
        if (!state?.id || state.phase !== "OPS" || recoveryPaused || tickInFlight.current) return;
        tickInFlight.current = true;
        setTicking(true);
        try {
            const res = await api.tick(state.id, minutes);
            await refresh();
            if (res.paused && state.first_recovery) {
                setPlaying(false);
                setView("incidents");
                return;
            }
            const parts = [];
            if (res.new_incidents?.length) parts.push(`${res.new_incidents.length} new incident(s)`);
            if (res.escalations?.length)
                parts.push(`⚠ ${res.escalations.map((e) => `${e.incident_id} ESCALATED (${e.flight_callsign} +${e.added_min}m)`).join(", ")}`);
            if (res.compensation_events?.length)
                parts.push(`💷 EU261 comp due: ${res.compensation_events.map((c) => `${c.callsign} $${c.amount_usd.toLocaleString()}`).join(", ")}`);
            if (res.aog_holds?.length)
                parts.push(`⛔ ${res.aog_holds.map((h) => `${h.callsign} HELD AOG`).join(", ")}`);
            if (res.aircraft_released?.length)
                parts.push(`✓ Maintenance released ${res.aircraft_released.join(", ")}`);
            if (parts.length) setToast(`▶ ${parts.join(" · ")} at ${res.clock.slice(11, 16)}Z`);
        } catch (e) {
            setPlaying(false);
            setToast(`⚠ TICK FAILED: ${e?.message || "backend error"} — auto-paused`);
        } finally {
            tickInFlight.current = false;
            setTicking(false);
        }
    }

    const groundedDecisionCount = state?.incidents?.filter(
        (i) => i.status === "open" && i.requires_aircraft_decision
    ).length || 0;
    const recovery = state?.incidents?.find((incident) => incident.id === state.first_recovery?.incident_id);

    const recoveryPaused = recovery?.status === "open";

    // Auto-advance loop while playing
    useEffect(() => {
        if (!playing || state?.phase !== "OPS" || recoveryPaused) return;
        const SPEED_MAP = {
            1: { interval: 1500, minutes: 5 },     // 5 sim min / 1.5s   = 200×
            2: { interval: 1200, minutes: 15 },    // 15 sim min / 1.2s  = 750×
            3: { interval: 1000, minutes: 30 },    // 30 sim min / 1s    = 1800×
            4: { interval: 900, minutes: 60 },     // 60 sim min / 0.9s  = 4000×
        };
        const cfg = SPEED_MAP[speed] || SPEED_MAP[2];
        let cancelled = false;
        const loop = async () => {
            if (cancelled) return;
            if (tickInFlight.current) return;
            await tick(cfg.minutes);
        };
        const t = setInterval(loop, cfg.interval);
        return () => {
            cancelled = true;
            clearInterval(t);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [playing, speed, state?.phase, state?.id, recoveryPaused]);

    // Keyboard accelerators. Real ops desks are driven from the keyboard;
    // every frequent action here was mouse-only. Inert while typing or while
    // a modal owns the keyboard (see useHotkeys).
    const hotkeys = useMemo(
        () => ({
            " ": () => {
                if (state?.phase === "OPS" && !recoveryPaused) setPlaying((p) => !p);
            },
            "[": () => {
                if (state?.phase === "OPS") tick(15);
            },
            "]": () => {
                if (state?.phase === "OPS") tick(30);
            },
            ...Object.fromEntries(NAV.map((n) => [n.key, () => setView(n.id)])),
        }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [state?.phase, state?.id, recoveryPaused]
    );
    useHotkeys(hotkeys);

    async function resolveIncident(iid, action) {
        const res = await api.resolve(state.id, iid, action);
        await refresh();
        if (res && res.ok === false) {
            setToast(`✕ ${res.reason || "Action not possible — pick another option"}`);
        } else if (res?.incident?.decision_grade) {
            const g = res.incident.decision_grade;
            setToast(
                `${g.verdict} decision · ${g.player_choice} ($${(g.player_impact_usd / 1000).toFixed(0)}k)` +
                    ` vs best ${g.best_choice} ($${(g.best_impact_usd / 1000).toFixed(0)}k)`
            );
        }
        return res;
    }

    async function endDay() {
        setPlaying(false);
        try {
            const result = await api.endDay(state.id);
            if (result?.ok === false) {
                setToast(result.reason || "Finish the outstanding decision before ending duty.");
                return;
            }
            await refresh();
            setView("debrief");
            setToast(null);
        } catch {
            setToast("Could not end duty. Try again.");
        }
    }

    async function restartDay() {
        if (!state?.id) return;
        const prompt = recovery
            ? "Restart First Recovery? This resets the scenario and discards the current decision."
            : "RESTART DAY — clock back to 04:00Z, incidents and decisions cleared. Roster kept. Continue?";
        if (!window.confirm(prompt)) return;
        setPlaying(false);
        try {
            await api.restartDay(state.id);
            await refresh();
            setView(recovery ? "incidents" : "live-occ");
            setToast(recovery ? "First Recovery restarted." : "▶ DAY RESTARTED · clock back to 04:00Z");
        } catch {
            setToast("Could not restart duty. Try again.");
        }
    }

    async function startDay() {
        await api.startDay(state.id);
        await refresh();
        setView("live-occ");
    }

    async function autoRoster() {
        const res = await api.autoRoster(state.id);
        await refresh();
        return res;
    }

    async function askAdvisor(incidentId, question) {
        setAdvisorBusy(true);
        try {
            const res = await api.advisor(state.id, { incident_id: incidentId, question });
            setAdvisorLast(res.response);
            await refresh();
            setView("advisor");
        } catch (e) {
            setAdvisorLast("Advisor channel offline.");
        } finally {
            setAdvisorBusy(false);
        }
    }

    async function newGame() {
        rememberGame(null);
        setState(null);
    }

    function exitToMenu() {
        // Preserve saved campaign in localStorage so the user can resume from boot
        if (state && state.phase === "OPS") {
            if (!window.confirm("Exit to menu? The current day is in progress — it will be saved and you can RESUME from the boot screen.")) return;
        }
        setPlaying(false);
        setView("roster");
        setState(null);
    }

    async function resumeGame() {
        const id = savedGameId();
        if (!id) return;
        setRestoring(true);
        setMenuError("");
        try {
            const s = await api.getState(id);
            setState(s);
            setView(initialView(s));
        } catch (error) {
            const missing = error.response?.status === 404;
            if (missing) rememberGame(null);
            setMenuError(missing ? SAVE_MISSING : SAVE_UNAVAILABLE);
        } finally {
            setRestoring(false);
        }
    }

    async function nextDay() {
        if (!state?.id) return;
        setNextDayBusy(true);
        try {
            const res = await api.nextDay(state.id);
            await refresh();
            setView("roster");
            if (res.pre_rostered_returns > 0) {
                setToast(`▶ DAY ${res.day_number} · ${res.pre_rostered_returns} long-haul return(s) auto-rostered with yesterday's crew`);
            } else {
                setToast(`▶ DAY ${res.day_number} commenced`);
            }
        } catch (e) {
            setToast(`⚠ Failed to roll day: ${e?.message}`);
        } finally {
            setNextDayBusy(false);
        }
    }

    if (!state) {
        return (
            <div className="App">
                <BootScreen onContinue={startNew} loading={loading} onResume={resumeGame} restoring={restoring} error={menuError} />
            </div>
        );
    }

    const openIncidentCount = state.incidents.filter((i) => i.status === "open").length;
    const rosterIncomplete = state.flights.filter((f) => {
        const req = f.required_crew;
        const total = req.CP + req.FO + req.SC + req.CC;
        return f.assigned_crew_ids.length < total;
    }).length;

    const showView = state.phase === "DEBRIEF" ? "debrief" : view;

    if (recovery && showView === "debrief") {
        return (
            <div className="App">
                <RecoveryBrief
                    incident={recovery}
                    flights={state.flights}
                    view={showView}
                    onRetry={restartDay}
                    onMenu={exitToMenu}
                />
                {toast && <div role="status" className="fixed bottom-6 right-6 panel p-3">{toast}</div>}
            </div>
        );
    }

    return (
        <div className="App">
            <HeaderBar
                state={state}
                onTick={tick}
                onEndDay={endDay}
                onResetGame={newGame}
                onRestartDay={restartDay}
                ticking={ticking}
                playing={playing}
                speed={speed}
                onTogglePlay={() => setPlaying((p) => !p)}
                onChangeSpeed={(s) => setSpeed(s)}
                groundedDecisionCount={groundedDecisionCount}
                recovery={recovery}
            />
            <div className="flex-1 flex overflow-hidden">
                <Sidebar
                    active={showView}
                    onSelect={setView}
                    state={state}
                    openIncidentCount={openIncidentCount}
                    rosterIncomplete={rosterIncomplete}
                    onExitToMenu={exitToMenu}
                />
                <div className="flex-1 overflow-hidden flex flex-col">
                    {recovery && showView !== "debrief" && (
                        <RecoveryBrief
                            incident={recovery}
                            flights={state.flights}
                            view={showView}
                            onSelect={setView}
                            onDebrief={endDay}
                        />
                    )}
                    {state.phase === "OPS" && (
                        <ProblemMonitor state={state} onOpenCrew={() => setView("disposition")} />
                    )}
                    {state.phase === "OPS" && <CascadeStrip state={state} />}
                    <div className={`flex-1 ${showView === "live-occ" ? "overflow-x-auto overflow-y-hidden" : "overflow-hidden"}`}>
                    {showView === "live-occ" && state.phase === "OPS" && (
                        <LiveOcc
                            state={state}
                            onOpenIncidents={() => setView("incidents")}
                            onOpenAircraft={() => setView("aircraft")}
                            onChanged={refresh}
                        />
                    )}
                    {showView === "roster" && (
                        <RosterBoard
                            state={state}
                            onOpenAssign={(f) => setAssignTarget(f)}
                            onStartDay={startDay}
                            onAutoRoster={autoRoster}
                        />
                    )}
                    {showView === "pairing-desk" && (
                        <FlightAssignmentDesk state={state} onChanged={refresh} onStartDay={startDay} />
                    )}
                    {showView === "aircraft" && <AircraftControl state={state} onChanged={refresh} />}
                    {showView === "timeline" && <FlightTimeline state={state} />}
                    {showView === "incidents" && (
                        <IncidentQueue
                            state={state}
                            onResolve={resolveIncident}
                            onAskAdvisor={(iid) => askAdvisor(iid, null)}
                            onOpenAircraftControl={() => setView("aircraft")}
                        />
                    )}
                    {showView === "crew" && <CrewPanel state={state} />}
                    {showView === "disposition" && (
                        <CrewDisposition state={state} onChanged={refresh} />
                    )}
                    {showView === "calendar" && <CrewRoster state={state} onChanged={refresh} />}
                    {showView === "advisor" && (
                        <AdvisorPanel
                            state={state}
                            busy={advisorBusy}
                            lastResponse={advisorLast}
                            onAsk={(q) => askAdvisor(null, q)}
                        />
                    )}
                    {showView === "regs" && <RegsHelp />}
                    {showView === "debrief" && (
                        <Debrief
                            state={state}
                            onNewGame={newGame}
                            onNextDay={nextDay}
                            nextDayBusy={nextDayBusy}
                        />
                    )}
                    </div>
                </div>
            </div>

            {assignTarget && (
                <AssignModal
                    state={state}
                    flight={state.flights.find((f) => f.id === assignTarget.id) || assignTarget}
                    onClose={() => setAssignTarget(null)}
                    onAssigned={() => refresh()}
                />
            )}

            {toast && (
                <div
                    data-testid="toast"
                    role="alert"
                    className="fixed bottom-6 right-6 panel px-4 py-3 z-40"
                    style={{ borderTop: "2px solid var(--status-warning)" }}
                >
                    <div className="label-key t-warn">ALERT</div>
                    <div className="font-mono-jb text-xs mt-1">{toast}</div>
                </div>
            )}
        </div>
    );
}

export default App;
