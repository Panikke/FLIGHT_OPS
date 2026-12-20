import random

import simulation as sim


def _exercise():
    state = sim.new_game("first_recovery")
    incident = next(i for i in state["incidents"] if i["id"] == state["first_recovery"]["incident_id"])
    flight = next(f for f in state["flights"] if f["id"] == incident["flight_id"])
    return state, incident, flight


def test_recovery_starts_at_a_crewed_and_paused_ground_incident():
    rng = random.getstate()
    state, incident, flight = _exercise()

    assert random.getstate() == rng
    assert state["phase"] == "OPS"
    assert state["clock"][11:16] == "06:00"
    assert sim.roster_completeness(state)["missing"] == []
    assert len(state["incidents"]) == 1
    assert (flight["callsign"], flight["origin"], flight["destination"]) == ("EGW210", "LHR", "AMS")
    assert incident["grounded_reg"] == "G-EAGA"
    assert sim.tick(state, 60)["paused"]
    assert state["clock"][11:16] == "06:00"
    assert not sim.end_day(state)["ok"]


def test_spare_preserves_both_sectors_and_retry_recreates_the_exercise():
    state, incident, flight = _exercise()
    saved_game_id = state["id"]

    grounded = sim.assign_aircraft(state, flight["pairing_id"], "G-EAGA")
    busy = sim.assign_aircraft(state, flight["pairing_id"], "G-EAGB")
    assert not grounded["ok"]
    assert not busy["ok"]
    result = sim.assign_aircraft(state, flight["pairing_id"], "G-EAGE")

    assert result["ok"]
    assert result["incident_resolved"] == incident["id"]
    assert result["decision_grade"]["verdict"] == "OPTIMAL"
    assert result["decision_grade"]["player_impact_usd"] == 1100
    sectors = [f for f in state["flights"] if f["pairing_id"] == flight["pairing_id"]]
    assert [f["aircraft_reg"] for f in sectors] == ["G-EAGE", "G-EAGE"]
    assert sum(f["pax_count"] for f in sectors) == 323
    assert incident["status"] == "resolved"
    assert not sim.is_clock_paused(state)
    assert sim.tick(state, 60)["new_incidents"] == []

    assert sim.end_day(state)["ok"]
    assert state["phase"] == "DEBRIEF"
    assert state["campaign_complete"]
    assert not sim.advance_to_next_day(state)["ok"]

    assert sim.restart_day(state)["ok"]
    assert state["id"] == saved_game_id
    assert state["phase"] == "OPS"
    assert not state["campaign_complete"]
    assert state["clock"][11:16] == "06:00"
    assert sim.is_clock_paused(state)
    assert state["first_recovery"]["incident_id"] == state["incidents"][0]["id"]
    assert state["flights"][0]["aircraft_reg"] == "G-EAGA"


def test_cancel_is_a_valid_more_expensive_choice():
    state, incident, flight = _exercise()
    result = sim.resolve_incident(state, incident["id"], "cancel")

    assert result["ok"]
    grade = result["incident"]["decision_grade"]
    assert grade["verdict"] == "SUBOPTIMAL"
    assert grade["best_choice"] == "G-EAGE"
    assert grade["player_impact_usd"] == state["kpis"]["cost_usd"] == 255131
    assert state["kpis"]["pax_disrupted"] == 323
    assert all(f["status"] == "cancelled" for f in state["flights"] if f["pairing_id"] == flight["pairing_id"])
    assert not sim.is_clock_paused(state)


def test_network_reset_cannot_bypass_the_exercise_decision():
    state, incident, flight = _exercise()
    pairings = [flight["pairing_id"]]

    result = sim.reset_to_zero(state, pairings)

    assert not result["applied"]
    assert any(w["code"] == "RTZ_EXERCISE" for w in result["warnings"])
    assert flight["status"] == "delayed"
    assert incident["status"] == "open"
    assert sim.is_clock_paused(state)
    assert state["kpis"]["cost_usd"] == 0
