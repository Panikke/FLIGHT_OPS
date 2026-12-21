import React, { useState } from "react";
import "./BootScreen.css";

const SCENARIOS = [
    {
        id: "first_recovery",
        label: "First Recovery",
        format: "Guided exercise",
        description: "A jet is grounded at Heathrow. Take over a prepared shift and recover its rotation.",
        objective: "Choose how to get the affected flights moving.",
        action: "Start recovery",
    },
    {
        id: "free_play",
        label: "Free Play",
        format: "Open campaign",
        description: "Build your crew roster, then respond to changing disruptions over as many days as you like.",
        objective: "See how long you can keep the airline running.",
        action: "Start duty shift",
    },
    {
        id: "survive_7",
        label: "Survive 7",
        format: "7-day challenge",
        description: "Take on a repeatable week of escalating disruptions and earn a final grade.",
        objective: "Compare your result on the same scenario seed.",
        action: "Start 7-day challenge",
    },
    {
        id: "planner_28",
        label: "Planner Mode",
        format: "28-day roster",
        description: "Plan crew groups, leave, standby coverage, and fleet availability before day one.",
        objective: "Build a roster that can handle disruptions.",
        action: "Start planning",
    },
];

function findSave() {
    try {
        return Boolean(localStorage.getItem("egw_occ_game_id"));
    } catch {
        return false;
    }
}

export default function BootScreen({ onContinue, loading, onResume, restoring, error }) {
    const [scenario, setScenario] = useState(SCENARIOS[0]);
    const [confirmReplace, setConfirmReplace] = useState(false);
    const busy = loading || restoring;
    const hasSaved = findSave();

    function start(event) {
        event.preventDefault();
        if (busy) return;
        if (hasSaved && !confirmReplace) {
            setConfirmReplace(true);
            return;
        }
        onContinue(scenario.id);
    }

    return (
        <div className="dispatch-boot" data-testid="boot-screen">
            <header className="dispatch-boot__masthead">
                <span className="dispatch-boot__brand">EGW <b>//</b> OCC</span>
                <span>London Heathrow <b>LHR</b></span>
            </header>
            <main className="dispatch-boot__main">
                <section className="dispatch-boot__hero" aria-labelledby="dispatch-brief">
                    <img className="dispatch-boot__photo" src={process.env.PUBLIC_URL + "/dispatch-apron.webp"} alt="" />
                    <div className="dispatch-boot__brief">
                        <p className="dispatch-boot__eyebrow">Eaglewing Operations Control</p>
                        <h1 id="dispatch-brief">You have<br />the desk.</h1>
                        <p>Run a Heathrow airline shift. Cover the roster, keep flights moving, and decide what to do when the plan falls apart.</p>
                    </div>
                </section>

                <form className="dispatch-boot__form" onSubmit={start} aria-busy={busy}>
                    <fieldset disabled={busy}>
                        <legend>Choose your assignment</legend>
                        <div className="dispatch-boot__scenarios">
                            {SCENARIOS.map((option) => (
                                <label className="dispatch-boot__option" key={option.id}>
                                    <input
                                        type="radio"
                                        name="scenario"
                                        value={option.id}
                                        aria-labelledby={`dispatch-label-${option.id}`}
                                        aria-describedby={`dispatch-description-${option.id}`}
                                        checked={option === scenario}
                                        onChange={() => {
                                            setScenario(option);
                                            setConfirmReplace(false);
                                        }}
                                        data-testid={`scenario-${option.id.replace("_", "-")}`}
                                    />
                                    <span className="dispatch-boot__card">
                                        <span className="dispatch-boot__format">{option.format}</span>
                                        <strong id={`dispatch-label-${option.id}`}>{option.label}</strong>
                                        <span className="dispatch-boot__desc" id={`dispatch-description-${option.id}`}>{option.description}</span>
                                    </span>
                                </label>
                            ))}
                        </div>
                    </fieldset>

                    <div className="dispatch-boot__actions">
                        <div className="dispatch-boot__objective">
                            <strong>{confirmReplace ? "Replace your saved campaign?" : "Your objective"}</strong>
                            <p aria-live="polite">{confirmReplace
                                ? "Starting a new assignment replaces the campaign saved in this browser."
                                : scenario.objective}</p>
                        </div>
                        <div className="dispatch-boot__buttons">
                            {hasSaved && onResume && (
                                <button type="button" className="dispatch-boot__resume" onClick={onResume} disabled={busy} data-testid="boot-resume-btn">
                                    Resume campaign
                                </button>
                            )}
                            <button type="submit" className="dispatch-boot__start" disabled={busy} data-testid="boot-start-btn">
                                {restoring ? "Checking save…" : loading ? "Loading assignment…" : confirmReplace ? "Replace and start" : scenario.action}
                                {!busy && <span aria-hidden="true">↗</span>}
                            </button>
                        </div>
                    </div>
                    {error && <p className="dispatch-boot__error" role="alert">{error}</p>}
                </form>
            </main>
        </div>
    );
}
