const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function getDropTimeParts(target, now = new Date()) {
  const remaining = Math.max(0, target.getTime() - now.getTime());

  return {
    days: Math.floor(remaining / DAY),
    hours: Math.floor((remaining % DAY) / HOUR),
    minutes: Math.floor((remaining % HOUR) / MINUTE),
    seconds: Math.floor((remaining % MINUTE) / SECOND),
    state: remaining === 0 ? "live" : "upcoming",
  };
}

function formatValue(value) {
  return String(value).padStart(2, "0");
}

function initDropCountdown(root) {
  const target = new Date(root.dataset.dropTarget);
  const values = Object.fromEntries(
    [...root.querySelectorAll("[data-drop-value]")].map((node) => [
      node.dataset.dropValue,
      node,
    ]),
  );
  const status = root.querySelector("[data-drop-status]");
  const accessibleStatus = root.querySelector("[data-drop-accessible]");
  let lastAnnouncement = "";
  let timerId;

  if (Number.isNaN(target.getTime())) {
    root.dataset.dropState = "invalid";
    if (status) status.textContent = "Дата старта уточняется";
    return;
  }

  const render = () => {
    const parts = getDropTimeParts(target);

    for (const key of ["days", "hours", "minutes", "seconds"]) {
      if (values[key]) values[key].textContent = formatValue(parts[key]);
    }

    root.dataset.dropState = parts.state;
    if (status) {
      status.textContent =
        parts.state === "live" ? "Дроп открыт" : "До старта продаж";
    }

    const announcement =
      parts.state === "live"
        ? "Дроп открыт"
        : `До старта ${parts.days} дней, ${parts.hours} часов, ${parts.minutes} минут`;

    if (accessibleStatus && announcement !== lastAnnouncement) {
      accessibleStatus.textContent = announcement;
      lastAnnouncement = announcement;
    }

    if (parts.state === "live" && timerId) window.clearInterval(timerId);
    return parts.state;
  };

  if (render() === "upcoming") timerId = window.setInterval(render, SECOND);
}

if (typeof document !== "undefined") {
  document
    .querySelectorAll("[data-drop-target]")
    .forEach((root) => initDropCountdown(root));
}
