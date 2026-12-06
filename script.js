document.getElementById("year").textContent = new Date().getFullYear();

// Campaign attribution, captured on arrival.
//
// Runs on every page, before anyone touches the form. A visitor who lands on
// a tagged link and then browses to another page before signing up would
// otherwise lose the tags entirely — the submit handler only ever saw the URL
// of the page the form is on. Stash on arrival, read back at submit.
//
// Only writes when the URL actually carries tags, so ordinary in-site
// navigation can't blank an earlier arrival. sessionStorage, not local: the
// attribution should die with the tab rather than credit a signup next week
// to a link clicked today.
(() => {
  const keys = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];
  const params = new URLSearchParams(window.location.search);
  /** @type {Record<string,string>} */
  const found = {};
  let any = false;
  for (const key of keys) {
    const value = params.get(key) || "";
    if (value) any = true;
    found[key] = value;
  }
  if (!any) return;
  try {
    sessionStorage.setItem("clocal_utm", JSON.stringify(found));
  } catch {
    // Private mode or blocked storage. Attribution falls back to
    // same-page-only, exactly as it behaved before. Never break the page.
  }
})();

// Per-channel download tracking. A visitor who arrived on a tagged link (the
// TikTok bio, an email, a story) has their source stashed above. When the page
// has loaded, point the App Store and Google Play buttons at that source, so
// App Store Connect (ct=) and Play Console (utm) show which channel brought
// the install. Untagged visitors keep ct=website. Runs on load because an
// inline script at the bottom of each page also touches the store links.
window.addEventListener("load", () => {
  try {
    const raw = sessionStorage.getItem("clocal_utm");
    if (!raw) return;
    const utm = JSON.parse(raw);
    const clean = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
    const source = clean(utm.utm_source);
    if (!source) return;
    const medium = clean(utm.utm_medium);
    const campaign = clean(utm.utm_campaign);
    const ct = (medium ? source + "-" + medium : source).slice(0, 30);
    document.querySelectorAll('a[href*="apps.apple.com"]').forEach((a) => {
      const u = new URL(a.href);
      u.searchParams.set("ct", ct);
      a.href = u.toString();
    });
    const referrer = "utm_source=" + source + "&utm_medium=" + (medium || "site") + "&utm_campaign=" + (campaign || "web");
    document.querySelectorAll('a[href*="play.google.com/store/apps/details"]').forEach((a) => {
      const u = new URL(a.href);
      u.searchParams.set("referrer", referrer);
      a.href = u.toString();
    });
  } catch {
    // Never break the page over attribution.
  }
});

const revealEls = document.querySelectorAll(
  ".quote, .step-card, .benefit-grid article, .who-card"
);

revealEls.forEach((el) => el.classList.add("reveal"));

const observer = new IntersectionObserver(
  (entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("in");
        observer.unobserve(entry.target);
      }
    });
  },
  { threshold: 0.15, rootMargin: "0px 0px -40px 0px" }
);

revealEls.forEach((el) => observer.observe(el));

const SUCCESS_COPY =
  "You’re on the waitlist, and in with a chance to win one of several vouchers for brunch at General Merchants. We’ll email you when your invite is ready.";

// Both endpoints fire on every signup (see submitWaitlist).
// 1. ClickClick CRM (Supabase) ingest — upserts a CRM contact
//    (source=clocal-waitlist). Its Resend confirm email needs clocal.co.uk
//    verified in Resend (not done yet), but the contact write happens
//    regardless. See ~/Projects/clickclick-crm/docs/clocal-waitlist-ingest.md.
//    Public project URL, safe to ship client-side (no secrets here).
const WAITLIST_URL =
  "https://gapybapywpdogexibtgj.supabase.co/functions/v1/waitlist-ingest";
// 2. FormSubmit — emails hello@clocal.co.uk on every signup. Activated and
//    working; this is the send that must succeed.
//
//    This URL, and the _subject/_template/_autoresponse fields below, live HERE
//    and not in the markup. They used to sit in every page as action= plus hidden
//    inputs, which put the endpoint, the auto-reply text and a _captcha="false"
//    switch in public view-source. On 5 Sep 2026 a spam bot scraped exactly that
//    and posted straight to FormSubmit ("John Doe", postcode "yes" — a value the
//    checks below would have rejected), so nothing in this file ever ran. Keeping
//    the endpoint out of the markup means an HTML-scraping bot finds no form to
//    abuse, and can no longer hand FormSubmit a captcha-off switch. Do not move
//    these back into the HTML.
const FORMSUBMIT_AJAX_URL = "https://formsubmit.co/ajax/hello@clocal.co.uk";

// Soft client checks only — not a guarantee. Honeypot helps bots; real proof = magic link later.
// Email: format only (local@domain.tld). Any TLD OK — no disposable/domain blocklists.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// UK postcode shape (outward + inward), e.g. BT7 1NN. Soft launch is BT7/BT9 but other UK codes OK.
const UK_POSTCODE_RE = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/;

/**
 * Small floating confirmation popup ("snackbar") — separate from the inline
 * .form-status text, so success is unmissable even if someone doesn't
 * scroll back down to the form after submitting.
 * @param {string} message
 * @param {"ok" | "error"} kind
 */
function showSnackbar(message, kind) {
  let el = document.getElementById("snackbar");
  if (!el) {
    el = document.createElement("div");
    el.id = "snackbar";
    el.className = "snackbar";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.classList.toggle("error", kind === "error");
  el.classList.remove("show");
  void el.offsetWidth; // restart animation if it's already showing
  el.classList.add("show");
  clearTimeout(showSnackbar._hideTimer);
  showSnackbar._hideTimer = setTimeout(() => el.classList.remove("show"), 6000);
}

/**
 * Big "you're in" confirmation, shown after a waitlist submit.
 *
 * Added 21 Sep 2026: someone submitted the form several times
 * because the only sign it worked was a small toast that hid after 6 seconds,
 * sat under the cookie bar on phones, and the form emptied so it looked like
 * nothing had happened. This one is centred, says the person's name and email
 * back to them, and stays until they close it.
 * @param {{ name: string, email: string, already?: boolean }} info
 */
function showSuccessModal(info) {
  const previous = document.getElementById("signup-modal");
  if (previous) previous.remove();
  const opener = /** @type {HTMLElement | null} */ (document.activeElement);
  const first = (info.name || "").split(/\s+/)[0];

  const overlay = document.createElement("div");
  overlay.id = "signup-modal";
  overlay.className = "signup-modal";

  const card = document.createElement("div");
  card.className = "signup-card";
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "true");
  card.setAttribute("aria-labelledby", "signup-title");

  const tick = document.createElement("div");
  tick.className = "signup-tick";
  tick.setAttribute("aria-hidden", "true");
  tick.innerHTML =
    '<svg viewBox="0 0 52 52"><path d="M14 27l8 8 16-17" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  const title = document.createElement("h2");
  title.id = "signup-title";
  title.textContent = info.already
    ? "You're already on the list" + (first ? ", " + first : "")
    : "You're on the list" + (first ? ", " + first : "") + "!";

  const lead = document.createElement("p");
  lead.className = "signup-lead";
  lead.textContent = info.already
    ? "We've already got you, so there's no need to sign up again."
    : "That went through. There's nothing else to do, and no need to sign up again.";

  const mail = document.createElement("p");
  mail.className = "signup-mail";
  mail.append("We'll email ");
  const strong = document.createElement("strong");
  strong.textContent = info.email;
  mail.append(strong, " when your invite is ready.");

  const note = document.createElement("p");
  note.className = "signup-note";
  note.textContent =
    "Emails come from hello@clocal.co.uk. If you can't find one, check your junk folder.";

  /* The follow ask, here and not on the form, because this is the one moment
     someone has just said yes and nothing is being asked of them. It is also
     a CONDITION of the draw now (see giveaway.html), so this is not a nudge
     for a nudge's sake — somebody who skips it can win and then not be able
     to claim. Primary button, with Done demoted to a plain link underneath,
     because the whole point is that it should be the obvious next tap. */
  const igWrap = document.createElement("div");
  igWrap.className = "signup-ig";

  const igLine = document.createElement("p");
  igLine.className = "signup-ig-line";
  igLine.textContent =
    "One last thing. The draw needs you to be following us, and it is where you will see who wins.";

  const ig = document.createElement("a");
  ig.className = "btn btn-pill large signup-ig-btn";
  ig.href = "https://www.instagram.com/clocal_app/";
  ig.target = "_blank";
  ig.rel = "noopener";
  ig.textContent = "Follow @clocal_app";

  igWrap.append(igLine, ig);

  const done = document.createElement("button");
  done.type = "button";
  done.className = "signup-done-link";
  done.textContent = "No thanks, I'm done";

  card.append(tick, title, lead, mail, note, igWrap, done);
  overlay.append(card);
  document.body.append(overlay);
  document.body.classList.add("signup-open");

  function close() {
    overlay.remove();
    document.body.classList.remove("signup-open");
    document.removeEventListener("keydown", onKey);
    if (opener && opener.focus) opener.focus();
  }
  /** @param {KeyboardEvent} e */
  function onKey(e) {
    if (e.key === "Escape") close();
    if (e.key === "Tab") {
      // Only one control inside, so keep focus on it.
      e.preventDefault();
      done.focus();
    }
  }
  done.addEventListener("click", close);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
  document.addEventListener("keydown", onKey);
  done.focus();
}

/**
 * Waitlist submit — fires BOTH paths on every signup, in parallel:
 *   1. CRM ingest  → files a contact in ClickClick CRM (source=clocal-waitlist)
 *   2. FormSubmit  → emails hello@clocal.co.uk
 *
 * They're independent and both should always run. The email is the one
 * that MUST land, so only its failure surfaces an error to the user.
 *
 * The CRM function often responds 500 today because its Resend confirm-mail
 * step isn't set up (clocal.co.uk not verified in Resend) — but it writes
 * the contact row BEFORE that step, so a non-ok response there is not a
 * real failure and must not block the signup or hide the email path.
 *
 * History: from 2026-08-12 to 2026-08-30 the CRM call ran first and a 200
 * from it skipped FormSubmit entirely — which silently stopped every signup
 * email (last one landed 12 Aug). Both-in-parallel since 2026-08-30.
 *
 * @param {{name: string, email: string, postcode: string, roles: string[], newsletter: boolean, referredBy?: string, utm?: Record<string,string>, subject?: string}} payload
 */
async function submitWaitlist(payload) {
  const utm = payload.utm || {};
  const [crm, mail] = await Promise.allSettled([
    fetch(WAITLIST_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
    fetch(FORMSUBMIT_AJAX_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        // Which page the signup came from — set per form via data-form-subject
        // (see the submit handler). Without it every page’s email said the same
        // thing, so there was no way to tell which page pulls signups.
        _subject: payload.subject || "CLocal waitlist",
        _template: "table",
        _autoresponse:
          "Thanks, you're on the CLocal waitlist for Northern Ireland. That also enters you for a chance to win one of several vouchers for brunch at General Merchants (18+, T&Cs apply). One thing worth doing now: follow @clocal_app on Instagram at https://www.instagram.com/clocal_app/ - it is where we announce the draw winners, and the rules ask entrants to be following us. We'll email you again when it's your turn.",
        name: payload.name,
        email: payload.email,
        postcode: payload.postcode,
        role: payload.roles.join(", "),
        newsletter: payload.newsletter ? "yes" : "no",
        referred_by: payload.referredBy || "",
        utm_source: utm.utm_source || "",
        utm_medium: utm.utm_medium || "",
        utm_campaign: utm.utm_campaign || "",
        utm_content: utm.utm_content || "",
        utm_term: utm.utm_term || "",
      }),
    }),
  ]);

  // CRM is best-effort — log, don't fail the signup over it.
  if (crm.status === "rejected" || !crm.value.ok) {
    console.warn(
      "Waitlist CRM ingest didn't confirm (contact may still have been saved):",
      crm.status === "rejected" ? crm.reason : crm.value.status,
    );
  }

  // The email to hello@clocal.co.uk has to land. FormSubmit's ajax endpoint
  // answers HTTP 200 even when it rejected the submit (form not activated,
  // spam-flagged, etc.), so check the JSON body's success flag too.
  if (mail.status === "rejected") {
    throw mail.reason instanceof Error
      ? mail.reason
      : new Error("Waitlist email send failed");
  }
  if (!mail.value.ok) {
    throw new Error(`Waitlist email send failed (${mail.value.status})`);
  }
  let mailJson = null;
  try {
    mailJson = await mail.value.clone().json();
  } catch (_) {
    /* non-JSON body — fall back to the HTTP status check above */
  }
  if (mailJson && String(mailJson.success) === "false") {
    throw new Error(`FormSubmit rejected the submit: ${mailJson.message || "unknown"}`);
  }
}

const form = document.getElementById("invite-form");
const status = document.getElementById("invite-status");

/** @returns {string[]} */
function getSelectedRoles() {
  if (!form) return [];
  return Array.from(
    /** @type {NodeListOf<HTMLInputElement>} */ (
      form.querySelectorAll('input[name="role"]:checked')
    )
  ).map((el) => el.value);
}

/** @param {string} role */
function selectWaitlistRole(role) {
  if (!form || !role) return;
  const checkbox = /** @type {HTMLInputElement | null} */ (
    form.querySelector(`input[name="role"][value="${role}"]`)
  );
  if (!checkbox) return;
  checkbox.checked = true;
  checkbox.dispatchEvent(new Event("change", { bubbles: true }));
  // Pre-selecting from a "Who it's for" card should be visible, not hidden
  // inside a collapsed dropdown.
  const roleField = /** @type {HTMLDetailsElement | null} */ (
    document.getElementById("role-field")
  );
  if (roleField) roleField.open = true;
}

// Keep the collapsed "I am a…" summary in sync with what's actually checked,
// so closing the dropdown doesn't hide the selection.
const roleSummaryText = document.getElementById("role-summary-text");

function updateRoleSummary() {
  if (!roleSummaryText) return;
  const roles = getSelectedRoles();
  roleSummaryText.textContent = roles.length ? `I am a… ${roles.join(", ")}` : "I am a…";
}

if (form) {
  form.querySelectorAll('input[name="role"]').forEach((el) => {
    el.addEventListener("change", updateRoleSummary);
  });
  // Pages that pre-check a role in HTML (e.g. creators.html, partners.html)
  // need the summary text synced on load too, not just on change.
  updateRoleSummary();
}

/**
 * @param {string} message
 * @param {"ok" | "error"} kind
 */
function setStatus(message, kind) {
  if (!status) return;
  status.hidden = false;
  status.classList.toggle("error", kind === "error");
  status.textContent = message;
}

/** @param {string} value */
function isValidEmail(value) {
  return EMAIL_RE.test(value);
}

/**
 * Uppercase and put one space before the inward code (last 3 chars).
 * @param {string} value
 * @returns {string}
 */
function normalizePostcode(value) {
  const compact = value.toUpperCase().replace(/\s+/g, "");
  if (compact.length < 5) return compact;
  return `${compact.slice(0, -3)} ${compact.slice(-3)}`;
}

/** @param {string} value */
function isValidUkPostcode(value) {
  return UK_POSTCODE_RE.test(value.toUpperCase().trim());
}

document.querySelectorAll("[data-role]").forEach((el) => {
  el.addEventListener("click", () => {
    const role = el.getAttribute("data-role");
    if (role) selectWaitlistRole(role);
  });
});

/**
 * PostHog funnel event. window.posthog only exists once the visitor has
 * pressed Allow on the consent bar (see consent.js), so a declined or
 * undecided visitor sends nothing. Never pass a name, email or postcode.
 * @param {string} event
 * @param {Record<string, unknown>} [props]
 */
function track(event, props) {
  try {
    if (window.posthog && typeof window.posthog.capture === "function") {
      window.posthog.capture(event, props || {});
    }
  } catch {
    // An analytics failure must never break the page.
  }
}

// Funnel step 2: any "Join the waitlist" button that jumps to the form.
document.querySelectorAll('a[href="#early-access"], a[href="#join"]').forEach((el) => {
  el.addEventListener("click", () => {
    const section = el.closest("section, header, footer");
    track("waitlist_cta_clicked", { location: section ? section.id || section.className : "" });
  });
});

if (form && status) {
  // Funnel step 3: first interaction with the form, once per page view.
  form.addEventListener("focusin", () => track("waitlist_form_started"), { once: true });

  // FormSubmit _next lands here after a successful classic POST.
  if (new URLSearchParams(window.location.search).get("waitlist") === "ok") {
    setStatus(SUCCESS_COPY, "ok");
  }

  form.addEventListener("submit", (event) => {
    // Always handled via fetch now (submitWaitlist), never a classic
    // navigating POST — that's what let the on-page confirmation silently
    // depend on FormSubmit's redirect actually round-tripping.
    event.preventDefault();

    const nameInput = /** @type {HTMLInputElement} */ (form.elements.namedItem("name"));
    const emailInput = /** @type {HTMLInputElement} */ (form.elements.namedItem("email"));
    const postcodeInput = /** @type {HTMLInputElement} */ (form.elements.namedItem("postcode"));
    const honey = /** @type {HTMLInputElement | null} */ (form.elements.namedItem("_honey"));
    const newsletterBox = /** @type {HTMLInputElement | null} */ (
      document.getElementById("invite-newsletter")
    );
    const newsletterValue = /** @type {HTMLInputElement | null} */ (
      document.getElementById("newsletter-value")
    );
    const name = nameInput.value.trim();
    const email = emailInput.value.trim();
    const postcodeRaw = postcodeInput.value.trim();
    const roles = getSelectedRoles();

    // Role is NOT required. It used to be, and on index.html the role field was
    // a <details> that rendered collapsed, so a visitor filled name, email and
    // postcode, pressed Join, and was rejected by a field they never saw was a
    // field. Every other page had it open with Consumer pre-ticked; the home
    // page, the one the ads point at, did not (found 14 Sep 2026). Someone who
    // tells us nothing is a consumer, which is what ~95% of them are anyway.
    // Postcode is NOT required, since 20 Sep 2026. It was, and it is the field
    // people quit on: a phone, a video ad, and a box asking where they live.
    // The waitlist only needs a name and an email to tell someone it is their
    // turn. A postcode that is given still has to look like a real UK one -
    // see the check below - but a blank one is fine and stores as "".
    if (!name || !email) {
      setStatus("Please fill in your name and email.", "error");
      return;
    }
    if (roles.length === 0) roles.push("Consumer");

    if (!isValidEmail(email)) {
      setStatus("Please enter a real email address (like name@example.com).", "error");
      return;
    }

    if (postcodeRaw && !isValidUkPostcode(postcodeRaw)) {
      setStatus("That postcode doesn't look right (e.g. BT7 1NN). Leave it blank if you'd rather not say.", "error");
      return;
    }

    // Same person, same roles, already signed up in this browser: say so
    // instead of sending a duplicate (this is what filled the inbox with
    // repeat signups from people unsure it had worked).
    const DONE_KEY = "clocal_waitlist_done";
    const doneId = email.toLowerCase() + "|" + roles.slice().sort().join(",");
    try {
      const doneList = JSON.parse(localStorage.getItem(DONE_KEY) || "[]");
      if (Array.isArray(doneList) && doneList.includes(doneId)) {
        setStatus(SUCCESS_COPY, "ok");
        showSuccessModal({ name, email, already: true });
        form.reset();
        updateRoleSummary();
        return;
      }
    } catch {
      // Storage blocked: fall through and submit as normal.
    }

    // One submit at a time. Without this, tapping the button again while
    // "Sending…" showed sent a second and third signup.
    if (form.dataset.sending === "1") return;
    const submitBtn = /** @type {HTMLButtonElement | null} */ (
      form.querySelector('button[type="submit"]')
    );
    const submitLabel = submitBtn ? submitBtn.textContent : "";

    const postcode = postcodeRaw ? normalizePostcode(postcodeRaw) : "";
    const newsletter = Boolean(newsletterBox && newsletterBox.checked);
    const referredBy = new URLSearchParams(window.location.search).get("ref") || "";
    // Ad/campaign attribution.
    //
    // Reading window.location.search at submit time only works if the visitor
    // signs up on the very page the tagged link landed them on. It does NOT
    // survive a real page change — land on index.html?utm_source=facebook,
    // click through to creators.html or a neighbourhood page, sign up there,
    // and every utm field arrives blank. The tags are on the URL the visitor
    // arrived at, not the one they submit from.
    //
    // So: stash whatever tags the visitor arrived with in sessionStorage the
    // first time we see them, and fall back to that at submit time. The URL
    // still wins when it has tags, so a second tagged link within the same
    // session re-attributes rather than being ignored. sessionStorage (not
    // local) means it dies with the tab, which is the right lifetime — a
    // signup a week later shouldn't still be credited to today's Facebook post.
    const UTM_KEYS = /** @type {const} */ ([
      "utm_source",
      "utm_medium",
      "utm_campaign",
      "utm_content",
      "utm_term",
    ]);
    const UTM_STORE_KEY = "clocal_utm";
    const utmParams = new URLSearchParams(window.location.search);

    /** @type {Record<string,string>} */
    let storedUtm = {};
    try {
      storedUtm = JSON.parse(sessionStorage.getItem(UTM_STORE_KEY) || "{}");
    } catch {
      storedUtm = {};
    }

    /** @type {Record<string,string>} */
    const utm = {};
    let sawTagInUrl = false;
    for (const key of UTM_KEYS) {
      const fromUrl = utmParams.get(key) || "";
      if (fromUrl) sawTagInUrl = true;
      utm[key] = fromUrl || storedUtm[key] || "";
    }

    // Only overwrite the stash when this URL actually carried tags, so a
    // plain in-site navigation can't wipe the arrival attribution.
    if (sawTagInUrl) {
      try {
        sessionStorage.setItem(UTM_STORE_KEY, JSON.stringify(utm));
      } catch {
        // Private mode / blocked storage — attribution degrades to
        // same-page-only, which is what it was before. Never break a signup.
      }
    }
    if (newsletterValue) newsletterValue.value = newsletter ? "yes" : "no";

    function markSubmitted() {
      form.dataset.sending = "";
      setStatus("✓ " + SUCCESS_COPY, "ok");
      showSuccessModal({ name, email });
      try {
        const doneList = JSON.parse(localStorage.getItem(DONE_KEY) || "[]");
        const list = Array.isArray(doneList) ? doneList : [];
        list.push(doneId);
        localStorage.setItem(DONE_KEY, JSON.stringify(list.slice(-20)));
      } catch {
        // Storage blocked: the duplicate guard just won't remember.
      }
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = "You're on the list ✓";
        // Fresh typing means a new signup, so unlock the button again.
        form.addEventListener(
          "input",
          () => {
            submitBtn.disabled = false;
            submitBtn.textContent = submitLabel;
          },
          { once: true }
        );
      }
      // Meta Pixel: fire the standard Lead event on a real, confirmed signup.
      if (window.fbq) {
        window.fbq("track", "Lead", {
          content_name: "waitlist_signup",
          utm_source: utm.utm_source,
          utm_campaign: utm.utm_campaign,
          utm_content: utm.utm_content,
        });
      }
      // Funnel step 4. Skipped for the honeypot path, which also lands here.
      if (!(honey && honey.value)) {
        track("waitlist_signup", {
          roles,
          has_postcode: Boolean(postcode),
          newsletter,
          utm_source: utm.utm_source,
          utm_medium: utm.utm_medium,
          utm_campaign: utm.utm_campaign,
          utm_content: utm.utm_content,
        });
      }
      form.reset();
      if (newsletterValue) newsletterValue.value = "yes";
      updateRoleSummary();
    }

    // Honeypot filled: pretend success, send nothing.
    if (honey && honey.value) {
      markSubmitted();
      return;
    }

    setStatus("Sending…", "ok");
    form.dataset.sending = "1";
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Sending…";
    }
    const subject = form.dataset.formSubject || "CLocal waitlist";
    submitWaitlist({ name, email, postcode, roles, newsletter, referredBy, utm, subject })
      .then(markSubmitted)
      .catch((err) => {
        console.error("Waitlist submit failed:", err);
        form.dataset.sending = "";
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = submitLabel;
        }
        setStatus(
          "Sorry, something went wrong sending that. Please try again or email hello@clocal.co.uk.",
          "error"
        );
        // Breakage alert: the normal path just failed for a real person, so
        // (a) tell Kathryn it's broken and (b) get the lead's details into
        // her inbox anyway so the signup isn't lost. Best-effort — if
        // FormSubmit itself is the outage this can't get through either,
        // which is what the external daily canary (GitHub Action) is for.
        reportWaitlistFailure({ name, email, postcode, roles, newsletter, referredBy }, err);
      });
  });
}

/**
 * Fire-and-forget alert to hello@clocal.co.uk that a waitlist submit failed,
 * carrying the lead's details and the error so nothing is lost and the
 * breakage is visible immediately.
 * @param {{name: string, email: string, postcode: string, roles: string[], newsletter: boolean}} payload
 * @param {unknown} err
 */
function reportWaitlistFailure(payload, err) {
  try {
    fetch(FORMSUBMIT_AJAX_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        _subject: "⚠️ CLocal waitlist submit FAILED — check the form",
        _template: "table",
        error: String(err && /** @type {Error} */ (err).message ? /** @type {Error} */ (err).message : err),
        page: location.href,
        when: new Date().toISOString(),
        name: payload.name,
        email: payload.email,
        postcode: payload.postcode,
        role: payload.roles.join(", "),
        newsletter: payload.newsletter ? "yes" : "no",
      }),
    }).catch(() => {});
  } catch (_) {
    /* never let the alert throw */
  }
}

// Support ticket page (support.html) — same FormSubmit pattern as waitlist.
const SUPPORT_OK =
  "Ticket sent. We’ll reply by email as soon as we can.";

const supportForm = document.getElementById("support-form");
const supportStatus = document.getElementById("support-status");

if (supportForm && supportStatus) {
  /** @param {string} message @param {"ok"|"error"} kind */
  function setSupportStatus(message, kind) {
    supportStatus.hidden = false;
    supportStatus.textContent = message;
    supportStatus.classList.toggle("error", kind === "error");
  }

  if (new URLSearchParams(window.location.search).get("sent") === "ok") {
    setSupportStatus(SUPPORT_OK, "ok");
    supportForm.reset();
    const firstRole = /** @type {HTMLInputElement | null} */ (
      supportForm.querySelector('input[name="role"][value="Consumer"]')
    );
    if (firstRole) firstRole.checked = true;
  }

  supportForm.addEventListener("submit", (event) => {
    const honey = /** @type {HTMLInputElement | null} */ (
      supportForm.querySelector('input[name="_honey"]')
    );
    const email = /** @type {HTMLInputElement | null} */ (
      supportForm.querySelector("#support-email")
    );
    const subject = /** @type {HTMLInputElement | null} */ (
      supportForm.querySelector("#support-subject")
    );
    const message = /** @type {HTMLTextAreaElement | null} */ (
      supportForm.querySelector("#support-message")
    );

    if (email && !EMAIL_RE.test(email.value.trim())) {
      event.preventDefault();
      setSupportStatus("Enter a real email so we can reply.", "error");
      return;
    }
    if (subject && subject.value.trim().length < 3) {
      event.preventDefault();
      setSupportStatus("Add a short subject.", "error");
      return;
    }
    if (message && message.value.trim().length < 10) {
      event.preventDefault();
      setSupportStatus("Tell us a bit more in the message.", "error");
      return;
    }
    if (honey && honey.value) {
      event.preventDefault();
      setSupportStatus(SUPPORT_OK, "ok");
      supportForm.reset();
      return;
    }
    setSupportStatus("Sending…", "ok");
  });
}

/* ---- Hero film -------------------------------------------------------
   The sales letter in the hero. Our own play control sits over the native
   one until the film starts.

   It is NOT autoplayed. The pitch is carried by a spoken voiceover, and
   browsers refuse sound until a real user gesture, so an autoplay would run
   the whole thing silently past someone once and then be gone. A click is
   a gesture, so starting it this way is the only route to sound on.

   Everything here is optional: if the markup is absent on a page, or the
   file 404s, the block simply does nothing and the rest of the page is
   unaffected.
   ------------------------------------------------------------------- */
(function heroFilm() {
  var film = document.querySelector(".hero-film");
  var video = document.getElementById("vsl");
  var button = document.getElementById("vsl-play");
  if (!film || !video || !button) return;

  // The markup ships with `controls` so that with JavaScript off the film is
  // still playable. With JS on we take them away until it starts, because a
  // native control bar sitting under our own poster overlay is just two sets
  // of buttons stacked on one another. They come back the moment it plays.
  video.controls = false;

  // Show/hide the overlay on the element as well as via the class.
  //
  // Honest note on why this exists, because the comment that was here first
  // was wrong. It claimed the CSS rule did not apply on partners.html. It does:
  // tested with the transition removed, `.hero-film.is-playing .hero-film-play`
  // computes to opacity 0 exactly as intended. What actually happened is that
  // the preview pane throttles CSS transitions when it is not in front, so a
  // 0.25s fade never finished and every reading came back as 1.
  //
  // Setting it on the element is kept anyway - it is one line, it makes the
  // state independent of stylesheet ordering across two different page
  // layouts, and pointer-events matters: without it the invisible overlay
  // would still swallow clicks meant for the video controls underneath.
  function setOverlay(visible) {
    button.style.opacity = visible ? "1" : "0";
    button.style.pointerEvents = visible ? "auto" : "none";
  }

  function reveal() {
    film.classList.remove("is-playing");
    setOverlay(true);
    video.controls = false;
  }

  button.addEventListener("click", function () {
    film.classList.add("is-playing");
    setOverlay(false);
    var started = video.play();
    // Safari returns undefined rather than a promise on older versions.
    if (started && typeof started.catch === "function") {
      started.catch(function () {
        // Autoplay policy or a missing file. Put the button back rather than
        // leaving a dead poster with no way to try again.
        reveal();
      });
    }
  });

  // Bring the invitation back whenever the film is not running, so someone
  // who pauses or finishes still has something to click.
  video.addEventListener("pause", reveal);
  video.addEventListener("ended", reveal);
  video.addEventListener("play", function () {
    film.classList.add("is-playing");
    setOverlay(false);
    video.controls = true;
  });

  /* ---- How far people actually watch ------------------------------------
     Clarity records that somebody visited. It cannot tell you whether the
     film earned its place in the hero, and impressions are not the question -
     the question is whether anyone gets past the first ten seconds.

     Five marks: started, then a quarter, half, three quarters, finished.
     Quarters rather than seconds so the numbers still mean the same thing if
     the cut changes length; the current film is 73s, a recut to 35s would
     make any fixed-second mark meaningless.

     Each fires ONCE per page view. Without the guard, scrubbing backwards and
     forwards past a mark would report one very engaged viewer as twenty, and
     a drop-off funnel built on that is worse than no funnel.

     Nothing here loads a tracker or holds a reference to one. It calls
     whatever is already on the page, and only if the visitor accepted
     cookies - consent.js is what decides that, and it is the only thing
     allowed to. With consent declined both calls are simply skipped. */
  var marks = { start: false, q1: false, q2: false, q3: false, done: false };

  function track(name) {
    // Clarity custom event. Shows up as a filter on Recordings, so you can
    // watch only the sessions of people who reached a given mark.
    try {
      if (typeof window.clarity === "function") {
        window.clarity("event", name);
      }
    } catch (e) {}
    // Meta custom event, so the same behaviour can build an ad audience.
    // Guarded separately: one being absent must not stop the other.
    try {
      if (typeof window.fbq === "function") {
        window.fbq("trackCustom", name);
      }
    } catch (e) {}
  }

  video.addEventListener("play", function () {
    if (marks.start) return;
    marks.start = true;
    track("vsl_play");
  });

  video.addEventListener("timeupdate", function () {
    var total = video.duration;
    if (!total || !isFinite(total)) return;
    var p = video.currentTime / total;
    if (p >= 0.25 && !marks.q1) { marks.q1 = true; track("vsl_25"); }
    if (p >= 0.5 && !marks.q2) { marks.q2 = true; track("vsl_50"); }
    if (p >= 0.75 && !marks.q3) { marks.q3 = true; track("vsl_75"); }
  });

  // `ended` rather than a 99% mark: a viewer who watches the lot and a viewer
  // who drags the scrubber to the end are not the same person, and only the
  // first fires this.
  video.addEventListener("ended", function () {
    if (marks.done) return;
    marks.done = true;
    track("vsl_complete");
  });
})();
