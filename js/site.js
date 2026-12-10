// site.js: page-wide behavior that is not part of the map: the dark / light mode toggle and
// the mobile menu. Loaded in <head> without "defer", so the theme is applied before the page
// is drawn (otherwise the page would flash one theme before switching to the other).

// ---------- Theme ----------
// A visitor's choice is remembered in their own browser with localStorage. localStorage can be
// blocked (for example in private windows), so every use is inside try/catch.
function getSavedTheme() {
    try {
        return localStorage.getItem("theme");
    } catch (error) {
        return null;
    }
}

function saveTheme(theme) {
    try {
        localStorage.setItem("theme", theme);
    } catch (error) {
        // Not saved; the toggle still works for this visit
    }
}

// With no saved choice, follow the device's light or dark setting
function startingTheme() {
    const saved = getSavedTheme();
    if (saved === "light" || saved === "dark") {
        return saved;
    }
    return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function applyTheme(theme) {
    const html = document.documentElement;
    // styles.css switches the page colors based on this attribute
    html.setAttribute("data-theme", theme);
    // The ArcGIS map components (Calcite) follow these classes
    html.classList.toggle("calcite-mode-dark", theme === "dark");
    html.classList.toggle("calcite-mode-light", theme === "light");
    // The ArcGIS SDK has one stylesheet per theme; point the <link> at the matching one
    document.getElementById("esriTheme").href = "https://js.arcgis.com/5.1/esri/themes/" + theme + "/main.css";
}

applyTheme(startingTheme());

// The buttons do not exist yet while <head> is being read, so wait until the page is loaded
document.addEventListener("DOMContentLoaded", () => {
    // ---------- Theme button ----------
    const themeButton = document.getElementById("themeToggle");

    function isLight() {
        return document.documentElement.getAttribute("data-theme") === "light";
    }

    // The button names the mode it switches to
    function updateThemeButton() {
        themeButton.textContent = isLight() ? "Dark mode" : "Light mode";
        themeButton.setAttribute("aria-pressed", String(isLight()));
    }

    themeButton.addEventListener("click", () => {
        const newTheme = isLight() ? "dark" : "light";
        applyTheme(newTheme);
        saveTheme(newTheme);
        updateThemeButton();
    });

    updateThemeButton();

    // ---------- Open on wide screens, closed on phones ----------
    // The map tools help and the map legend take up too much room on a phone, so they start
    // closed there. 901px matches the breakpoint in styles.css. Setting the attribute works
    // whether or not the ArcGIS components have finished loading.
    if (window.matchMedia("(min-width: 901px)").matches) {
        document.getElementById("toolsInfo").setAttribute("open", "");
        document.getElementById("legendExpand").setAttribute("expanded", "");
    }

    // ---------- Mobile menu ----------
    // On narrow screens the section links are hidden behind a Menu button (see styles.css)
    const menuButton = document.getElementById("menuButton");
    const navLinks = document.getElementById("navLinks");

    function setMenuOpen(open) {
        navLinks.classList.toggle("open", open);
        menuButton.setAttribute("aria-expanded", String(open));
        menuButton.textContent = open ? "Close" : "Menu";
    }

    menuButton.addEventListener("click", () => {
        setMenuOpen(!navLinks.classList.contains("open"));
    });

    // Close the menu after a section is chosen
    for (const link of navLinks.querySelectorAll("a")) {
        link.addEventListener("click", () => setMenuOpen(false));
    }
});
