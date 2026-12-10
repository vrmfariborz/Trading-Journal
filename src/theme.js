const query = new URLSearchParams(window.location.search)
if (query.get("dark") === "on") document.documentElement.classList.add("dark")
