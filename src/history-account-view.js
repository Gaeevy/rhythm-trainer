export class HistoryAccountView {
    constructor(history) {
        this.history = history;
        this.main = document.querySelector("main");
        this.panel = document.createElement("section");
        this.panel.className = "history-account";
        this.panel.setAttribute("aria-label", "Practice account");
        this.panel.innerHTML = `
            <div class="history-account-bar" role="group" aria-label="Practice account" hidden>
                <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>
                <span data-account></span>
                <button type="button" data-reauth hidden>Sign in</button>
                <button type="button" data-logout aria-label="Sign out" title="Sign out">
                    <span>Sign out</span>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4H4v16h6M10 12h11m-5-5 5 5-5 5"/></svg>
                </button>
            </div>
            <form>
                <h2>Sign in to Rhythm Trainer</h2>
                <label>Username <input name="username" autocomplete="username" required maxlength="128"></label>
                <label>Password <input name="password" type="password" autocomplete="current-password" required maxlength="1024"></label>
                <button type="submit">Sign in</button>
            </form>
            <p role="status" data-account-status></p>`;
        this.form = this.panel.querySelector("form");
        this.submit = this.form.querySelector("button");
        this.status = this.panel.querySelector("[data-account-status]");
        this.logout = this.panel.querySelector("[data-logout]");
        this.reauth = this.panel.querySelector("[data-reauth]");
        this.bar = this.panel.querySelector(".history-account-bar");
        this.name = this.bar.querySelector("[data-account]");
        this.main.querySelector(".page-header").append(this.bar);
        this.main.before(this.panel);
        this.form.addEventListener("submit", async event => {
            event.preventDefault();
            this.error = "";
            this.submit.disabled = true;
            const form = new FormData(this.form);
            const password = form.get("password");
            this.form.elements.password.value = "";
            try {
                await history.signIn(form.get("username"), password);
                this.expanded = false;
            } catch (error) {
                this.error = error.status ? error.message : "Could not reach the server. Try signing in again.";
            } finally {
                this.submit.disabled = false;
                this.update();
            }
        });
        this.reauth.addEventListener("click", () => {
            this.expanded = !this.expanded;
            this.update();
            if (this.expanded) this.form.elements.username.focus();
        });
        this.logout.addEventListener("click", async () => {
            this.error = "";
            this.expanded = false;
            this.submit.disabled = true;
            try { await history.signOut(); } finally {
                this.submit.disabled = false;
                this.update();
                this.form.elements.username.focus();
            }
        });
        this.update();
    }

    update() {
        const { available, verified, user, authMessage } = this.history;
        this.main.hidden = !available;
        this.main.inert = !available;
        this.bar.hidden = !available;
        this.name.textContent = this.name.title = user?.username ?? "";
        this.reauth.hidden = verified;
        this.reauth.setAttribute("aria-expanded", String(Boolean(this.expanded)));
        this.form.hidden = available && (verified || !this.expanded);
        this.status.textContent = this.error || authMessage;
        this.status.hidden = !this.status.textContent;
        this.panel.hidden = this.form.hidden && this.status.hidden;
    }
}
