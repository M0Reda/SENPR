"""
advisor_app.py -- Advisor ticket inbox (Gradio)
===============================================
Run:  cd edubot && python src/advisor_app.py     ->  http://localhost:7861

NOTE: login here is by advisor ID only (demo). In production put this behind
your backend's real authentication and pass the authenticated advisor ID.
TicketStore still enforces that only the student's own advisor can decide.
"""

from __future__ import annotations

import sys
from pathlib import Path

import gradio as gr

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str((ROOT / "../EduBot_Dataset_v1.2/scripts").resolve()))

from advisor_tickets import default_store  # noqa: E402
from bot import _get_db  # noqa: E402
from schedule_planner import validate  # noqa: E402

store = default_store()
ICON = {"CRITICAL": "🔴", "HIGH": "🟠", "MEDIUM": "🟡", "LOW": "🟢"}
COLS = ["ID", "Priority", "Danger", "Student", "Term", "Credits", "Created"]


def _rows(adv: str):
    db = _get_db()
    out = []
    for t in store.list_for_advisor(adv, "PENDING"):
        name = db.name(t["student_id"]) if t["student_id"] in db.users else t["student_id"]
        out.append([t["id"], t["priority"], f"{ICON.get(t['danger_level'], '')} {t['danger_level']}",
                    f"{name} ({t['student_id']})", t["term"], t["credit_hours"], t["created_at"]])
    return out


def login(adv: str):
    """Manual advisor-ID login (local development only; disabled when EDUBOT_REQUIRE_JWT=1)."""
    from auth_jwt import require_jwt
    if require_jwt():
        return gr.update(), gr.update(visible=False), "🔒 Open the inbox from the portal.", "", []
    return _enter(adv.strip())


def auto_login(request: gr.Request):
    """Advisor identity comes from the portal's verified JWT, never from user input."""
    from auth_jwt import require_jwt, token_from_request, verify
    who = verify(token_from_request(request))
    if who and who["role"] == "Advisor":
        return _enter(who["id"])
    if require_jwt():
        return gr.update(), gr.update(visible=False), "🔒 Advisor access only. Open this from the portal.", "", []
    return gr.update(), gr.update(), "", "", []


def _enter(adv: str):
    if adv not in _get_db().advisors:
        return gr.update(), gr.update(visible=False), "❌ Unknown advisor ID.", adv, []
    return gr.update(visible=False), gr.update(visible=True), f"Signed in as {adv}", adv, _rows(adv)


def show(adv: str, tid):
    t = store.get(int(tid)) if tid else None
    if not t or t["advisor_id"] != adv:
        return "Ticket not found."
    lines = [f"### Ticket #{t['id']} — {ICON.get(t['danger_level'], '')} {t['danger_level']} / {t['priority']}",
             f"**Student:** {t['student_id']}  \n**Term:** {t['term']}  \n**Status:** {t['status']}  \n"
             f"**Total:** {t['credit_hours']} credits", "**Courses**"]
    lines += [f"- {c['code']} {c['title']} ({c['credit_hours']} cr)" for c in t["courses"]]
    lines += ["**Why this priority**"] + [f"- {r}" for r in t["reasons"]]
    return "\n".join(lines)


def _decide(adv: str, tid, note: str, approve: bool):
    try:
        tid = int(tid)
        if approve:
            db = _get_db()

            def revalidate(t):
                rec = db.record(t["student_id"])          # live data, not the stale proposal
                return validate(db, rec, t["term"], [c["code"] for c in t["courses"]])

            def offering(code, term):
                return next((oid for oid, o in db.offerings.items()
                             if o["course_code"] == code and db.off_label(o) == term), None)

            store.approve(tid, adv, revalidate, offering, note)
            msg = f"✅ Ticket #{tid} approved; schedule applied."
        else:
            store.reject(tid, adv, note)
            msg = f"🚫 Ticket #{tid} rejected."
    except Exception as e:
        msg = f"⚠️ {e}"
    return msg, _rows(adv)


with gr.Blocks(title="EduBot — Advisor Inbox") as app:
    adv_state = gr.State("")
    with gr.Group() as login_box:
        adv_in = gr.Textbox(label="Advisor ID", placeholder="e.g. EMP190101")
        login_btn = gr.Button("Sign in")
    with gr.Group(visible=False) as inbox:
        status = gr.Markdown()
        table = gr.Dataframe(headers=COLS, interactive=False, label="Pending schedule tickets (most urgent first)")
        refresh = gr.Button("🔄 Refresh")
        tid_in = gr.Number(label="Ticket ID", precision=0)
        view = gr.Markdown()
        note = gr.Textbox(label="Note (optional)")
        with gr.Row():
            ok = gr.Button("✅ Approve & apply schedule", variant="primary")
            no = gr.Button("🚫 Reject")
        result = gr.Markdown()

    login_btn.click(login, [adv_in], [login_box, inbox, status, adv_state, table])
    app.load(auto_login, None, [login_box, inbox, status, adv_state, table])
    refresh.click(lambda a: _rows(a), [adv_state], [table])
    tid_in.change(show, [adv_state, tid_in], [view])
    ok.click(lambda a, t, n: _decide(a, t, n, True), [adv_state, tid_in, note], [result, table])
    no.click(lambda a, t, n: _decide(a, t, n, False), [adv_state, tid_in, note], [result, table])

if __name__ == "__main__":
    import os
    app.launch(server_name=os.environ.get("GRADIO_SERVER_NAME", "127.0.0.1"),
               server_port=int(os.environ.get("GRADIO_SERVER_PORT", "7861")))
