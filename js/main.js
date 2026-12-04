// main.js: loads the FEMA National Risk Index layer and wires up the controls.
// The page itself is in index.html and the styling is in css/styles.css.
// It is loaded as a regular script with "defer", so it also works when index.html is opened
// straight from a folder (file://), where browsers block external module scripts.

// ---------- Settings ----------
// Item ID of "National Risk Index Census Tracts" (FEMA, ArcGIS Living Atlas)
const NRI_ITEM_ID = "9da4eeb936544335a6db0cd7a8448a51";
const STATE_WHERE = "STATEABBRV = 'TN'";

// Counties where individuals could apply for FEMA assistance after Hurricane Helene
// (TEMA Flash Report #11, October 4, 2024), and the county of the 2016 Chimney Tops 2 fire
const HELENE_COUNTIES = ["Carter", "Cocke", "Greene", "Hamblen", "Hawkins", "Johnson", "Unicoi", "Washington"];
const SEVIER_COUNTY = ["Sevier"];

// FEMA rating labels from highest to lowest, and one color for each (ColorBrewer sequential palettes)
const RATINGS = ["Very High", "Relatively High", "Relatively Moderate", "Relatively Low", "Very Low"];
const HIGH_RATINGS = ["Relatively High", "Very High"];
const LOW_RATINGS = ["Relatively Low", "Very Low"];
const PALETTES = {
    risk: ["#800026", "#e31a1c", "#fd8d3c", "#fecc5c", "#ffffb2"],
    resilience: ["#08519c", "#3182bd", "#6baed6", "#bdd7e7", "#eff3ff"]
};
const GRAY = "#bdbdbd";
const OUTLINE = { color: [255, 255, 255, 0.5], width: 0.3 };

// The first four choices in the "Map shows" menu
const COMPOSITE_VIEWS = [
    { field: "RISK_RATNG", label: "Overall risk rating (all hazards)", palette: "risk" },
    { field: "EAL_RATNG", label: "Expected annual loss rating (all hazards)", palette: "risk" },
    { field: "SOVI_RATNG", label: "Social vulnerability rating", palette: "risk" },
    { field: "RESL_RATNG", label: "Community resilience rating", palette: "resilience" }
];

// ---------- Page elements ----------
const mapElement = document.querySelector("arcgis-map");
const viewSelect = document.getElementById("viewSelect");
const areaSelect = document.getElementById("areaSelect");
const needsHelpBox = document.getElementById("needsHelpBox");
const statsSummary = document.getElementById("statsSummary");
const statsTable = document.getElementById("statsTable");
const statusText = document.getElementById("status");
const clearButton = document.getElementById("clearButton");

// ---------- Small helper functions ----------
function setStatus(message, isError) {
    statusText.textContent = message;
    statusText.classList.toggle("error", Boolean(isError));
}

// Create an element with optional text and class name
function makeElement(tag, text, className) {
    const element = document.createElement(tag);
    if (text !== undefined) {
        element.textContent = text;
    }
    if (className) {
        element.className = className;
    }
    return element;
}

function percent(part, whole) {
    return whole ? (part / whole * 100).toFixed(1) + "%" : "n/a";
}

// A county list becomes: (UPPER(COUNTY) LIKE 'CARTER%' OR UPPER(COUNTY) LIKE 'COCKE%' ...)
function countyWhere(names) {
    const tests = names.map((name) => "UPPER(COUNTY) LIKE '" + name.toUpperCase() + "%'");
    return "(" + tests.join(" OR ") + ")";
}

function quotedList(values) {
    return values.map((value) => "'" + value + "'").join(",");
}

// Wait until the arcgis-map component has been set up and its map view is ready
// (the same approach as the first working version of this page)
async function whenViewReady() {
    await customElements.whenDefined("arcgis-map");
    if (typeof mapElement.viewOnReady === "function") {
        await mapElement.viewOnReady();
    } else {
        await new Promise((resolve) => mapElement.addEventListener("arcgisViewReadyChange", resolve, { once: true }));
    }
}

async function main() {
    // Each step updates the status line, so if the page stops, the message shows where
    setStatus("Step 1 of 3: loading the ArcGIS SDK...");
    const [FeatureLayer] = await $arcgis.import(["@arcgis/core/layers/FeatureLayer.js"]);

    setStatus("Step 2 of 3: waiting for the map...");
    await whenViewReady();

    setStatus("Step 3 of 3: loading the National Risk Index layer...");

    // ---------- The layer ----------
    const nri = new FeatureLayer({
        portalItem: { id: NRI_ITEM_ID },
        outFields: ["*"],
        opacity: 0.75,
        title: "NRI census tracts (Tennessee)",
        definitionExpression: STATE_WHERE
    });
    await nri.load();

    // ---------- Choices for "Map shows" ----------
    // Every hazard has a risk rating field that ends in _RISKR (for example WFIR_RISKR).
    // The hazard's name is the first part of the field's alias.
    const hazards = nri.fields
        .filter((field) => field.name.endsWith("_RISKR"))
        .map((field) => ({
            field: field.name,
            label: field.alias.split(" - ")[0].trim()
        }))
        .sort((a, b) => a.label.localeCompare(b.label));

    const views = {};
    const compositeGroup = document.createElement("optgroup");
    compositeGroup.label = "Composite measures";
    for (const view of COMPOSITE_VIEWS) {
        // riskField is the risk rating the checkbox uses; for composite measures it is overall risk
        views[view.field] = { field: view.field, label: view.label, palette: view.palette, riskField: "RISK_RATNG" };
        const option = makeElement("option", view.label);
        option.value = view.field;
        compositeGroup.appendChild(option);
    }
    viewSelect.appendChild(compositeGroup);

    const hazardGroup = document.createElement("optgroup");
    hazardGroup.label = "Single hazard rating";
    for (const hazard of hazards) {
        // For a single hazard, the checkbox uses that hazard's own risk rating
        views[hazard.field] = { field: hazard.field, label: hazard.label + " risk rating", palette: "risk", riskField: hazard.field };
        const option = makeElement("option", hazard.label);
        option.value = hazard.field;
        hazardGroup.appendChild(option);
    }
    viewSelect.appendChild(hazardGroup);

    // ---------- Current choices ----------
    const areas = {
        all: STATE_WHERE,
        helene: STATE_WHERE + " AND " + countyWhere(HELENE_COUNTIES),
        sevier: STATE_WHERE + " AND " + countyWhere(SEVIER_COUNTY)
    };

    function currentView() {
        return views[viewSelect.value];
    }

    // The "where" clause for the areas in focus: the chosen area, plus the checkbox if it is ticked
    function focusWhere() {
        let where = areas[areaSelect.value];
        if (needsHelpBox.checked) {
            where += " AND " + currentView().riskField + " IN (" + quotedList(HIGH_RATINGS) + ")";
            where += " AND RESL_RATNG IN (" + quotedList(LOW_RATINGS) + ")";
        }
        return where;
    }

    // ---------- Colors ----------
    function makeRenderer(view) {
        const colors = PALETTES[view.palette];
        const infos = RATINGS.map((rating, i) => ({
            value: rating,
            label: rating,
            symbol: { type: "simple-fill", color: colors[i], outline: OUTLINE }
        }));
        return {
            type: "unique-value",
            field: view.field,
            uniqueValueInfos: infos,
            defaultSymbol: { type: "simple-fill", color: GRAY, outline: OUTLINE },
            defaultLabel: "Not applicable, insufficient data or no rating"
        };
    }

    // ---------- Popup ----------
    function addRow(table, label, value) {
        const row = document.createElement("tr");
        row.append(makeElement("th", label), makeElement("td", value));
        table.appendChild(row);
    }

    function makePopupContent(attributes) {
        const content = makeElement("div", undefined, "tract-popup");

        const summary = document.createElement("table");
        addRow(summary, "County", attributes.COUNTY + " County");
        if (typeof attributes.POPULATION === "number") {
            addRow(summary, "Population", Math.round(attributes.POPULATION).toLocaleString());
        }
        for (const view of COMPOSITE_VIEWS) {
            addRow(summary, view.label, attributes[view.field] || "No rating");
        }
        content.appendChild(summary);

        // Hazards with a rating, highest first
        const rated = hazards
            .map((hazard) => ({ label: hazard.label, rating: attributes[hazard.field] }))
            .filter((hazard) => RATINGS.includes(hazard.rating))
            .sort((a, b) => RATINGS.indexOf(a.rating) - RATINGS.indexOf(b.rating) || a.label.localeCompare(b.label));
        if (rated.length > 0) {
            content.appendChild(makeElement("h4", "Risk rating by hazard type"));
            const hazardTable = document.createElement("table");
            for (const hazard of rated) {
                addRow(hazardTable, hazard.label, hazard.rating);
            }
            content.appendChild(hazardTable);
        }
        return content;
    }

    nri.popupTemplate = {
        outFields: ["*"],
        title: (event) => {
            const attributes = event.graphic.attributes;
            return attributes.COUNTY + " County" + (attributes.NRI_ID ? ", tract " + attributes.NRI_ID : "");
        },
        content: (event) => makePopupContent(event.graphic.attributes)
    };

    // ---------- Add the layer ----------
    nri.renderer = makeRenderer(currentView());
    mapElement.map.add(nri);
    const layerView = await mapElement.view.whenLayerView(nri);

    // ---------- Counting ----------
    // Returns a Map such as { "Very High" => 12, "Very Low" => 340 } for the tracts that match "where"
    async function countByRating(field, where) {
        const query = nri.createQuery();
        query.where = where;
        query.returnGeometry = false;
        query.groupByFieldsForStatistics = [field];
        query.outStatistics = [{
            statisticType: "count",
            onStatisticField: nri.objectIdField,
            outStatisticFieldName: "n"
        }];
        const result = await nri.queryFeatures(query);
        const counts = new Map();
        for (const feature of result.features) {
            counts.set(feature.attributes[field], feature.attributes.n);
        }
        return counts;
    }

    function sum(counts, ratings) {
        return ratings.reduce((total, rating) => total + (counts.get(rating) || 0), 0);
    }

    function total(counts) {
        return [...counts.values()].reduce((a, b) => a + b, 0);
    }

    // Each update gets a number, so a slow older answer cannot replace a newer one
    let latestUpdate = 0;

    // ---------- Table next to the map ----------
    async function showStats(updateNumber) {
        const view = currentView();
        const inFocus = await countByRating(view.field, focusWhere());
        const statewide = await countByRating(view.field, STATE_WHERE);
        if (updateNumber !== latestUpdate) {
            return; // a newer choice was made while these counts were loading
        }
        const focusTotal = total(inFocus);
        const stateTotal = total(statewide);
        const colors = PALETTES[view.palette];

        statsSummary.textContent = view.label + ": " + focusTotal.toLocaleString() + " of " +
            stateTotal.toLocaleString() + " Tennessee census tracts in focus.";

        const table = document.createElement("table");
        const head = document.createElement("tr");
        head.append(makeElement("th", "Rating"), makeElement("th", "Tracts"), makeElement("th", "Share"), makeElement("th", "Statewide"));
        table.appendChild(head);

        const rows = RATINGS.map((rating, i) => ({
            label: rating,
            color: colors[i],
            focus: inFocus.get(rating) || 0,
            state: statewide.get(rating) || 0
        }));
        rows.push({
            label: "Not rated",
            color: GRAY,
            focus: focusTotal - sum(inFocus, RATINGS),
            state: stateTotal - sum(statewide, RATINGS)
        });

        for (const row of rows) {
            const swatch = makeElement("span", undefined, "swatch");
            swatch.style.backgroundColor = row.color;
            const first = document.createElement("td");
            first.append(swatch, row.label);

            const tr = document.createElement("tr");
            tr.append(
                first,
                makeElement("td", row.focus.toLocaleString()),
                makeElement("td", percent(row.focus, focusTotal)),
                makeElement("td", percent(row.state, stateTotal))
            );
            table.appendChild(tr);
        }
        statsTable.replaceChildren(table);
    }

    // ---------- Updating the page ----------
    async function update() {
        latestUpdate++;
        const thisUpdate = latestUpdate;

        const view = currentView();
        nri.renderer = makeRenderer(view);
        // Tracts that are not in focus are grayed out and made partly transparent
        layerView.featureEffect = {
            filter: { where: focusWhere() },
            excludedEffect: "grayscale(100%) opacity(35%)"
        };

        try {
            await showStats(thisUpdate);
            if (thisUpdate === latestUpdate) {
                setStatus("Calculated using the live FEMA layer.");
            }
        } catch (error) {
            console.error(error);
            setStatus("Could not update the table: " + error.message, true);
        }
    }

    viewSelect.addEventListener("change", update);
    areaSelect.addEventListener("change", update);
    needsHelpBox.addEventListener("change", update);

    // ---------- Clear button for the two measurement tools ----------
    clearButton.addEventListener("click", () => {
        document.querySelector("arcgis-distance-measurement-2d").clear();
        document.querySelector("arcgis-area-measurement-2d").clear();
    });

    await update();
}

main().catch((error) => {
    console.error(error);
    setStatus("The map could not be loaded: " + error.message, true);
});
