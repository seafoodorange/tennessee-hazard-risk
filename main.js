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
const shareButton = document.getElementById("shareButton");
const shareLink = document.getElementById("shareLink");
const downloadButton = document.getElementById("downloadButton");
const hiddenHazardsText = document.getElementById("hiddenHazards");

// Settings in the page address, for shared links, for example:
// index.html?view=WFIR_RISKR&area=sevier&highlight=1&x=-83.5&y=35.7&z=10
const urlSettings = new URLSearchParams(window.location.search);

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
        title: "FEMA National Risk Index (Tennessee)",
        definitionExpression: STATE_WHERE
    });
    await nri.load();

    // ---------- Choices for "Map shows" ----------
    // Every hazard has a risk rating field that ends in _RISKR (for example WFIR_RISKR).
    // The hazard's name is the first part of the field's alias.
    const allHazards = nri.fields
        .filter((field) => field.name.endsWith("_RISKR"))
        .map((field) => ({
            field: field.name,
            label: field.alias.split(" - ")[0].trim()
        }))
        .sort((a, b) => a.label.localeCompare(b.label));

    // Count the Tennessee tracts with a real rating (Very Low to Very High) for each hazard.
    // Hazards with none, such as tsunami, are left out of the menu. The counts come from the
    // live layer, so the menu follows the data if FEMA updates it.
    const ratedCounts = await Promise.all(allHazards.map((hazard) =>
        nri.queryFeatureCount({
            where: STATE_WHERE + " AND " + hazard.field + " IN (" + quotedList(RATINGS) + ")"
        })
    ));
    const hazards = allHazards.filter((hazard, i) => ratedCounts[i] > 0);
    const notRated = allHazards.filter((hazard, i) => ratedCounts[i] === 0);

    // Name the hazards that were left out, in the Data section
    hiddenHazardsText.textContent = notRated.length > 0
        ? notRated.map((hazard) => hazard.label.toLowerCase()).join(", ")
        : "none";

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

    // A shared link can set the starting choices; values that do not exist are ignored
    if (urlSettings.get("view") in views) {
        viewSelect.value = urlSettings.get("view");
    }
    if (urlSettings.get("area") in areas) {
        areaSelect.value = urlSettings.get("area");
    }
    needsHelpBox.checked = urlSettings.get("highlight") === "1";

    function currentView() {
        return views[viewSelect.value];
    }

    // The visible name of the chosen area, for example "Sevier County (2016 Chimney Tops 2 fire)"
    function areaName() {
        return areaSelect.options[areaSelect.selectedIndex].text;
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
            // The heading shown in the legend
            legendOptions: { title: view.label },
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

    // Remember the census tract that was clicked last, so its ratings can go on the downloaded image.
    // Clicking somewhere with no tract clears it.
    let selectedTract = null;
    mapElement.view.on("click", async (event) => {
        const hit = await mapElement.view.hitTest(event, { include: [nri] });
        selectedTract = hit.results.length > 0 ? hit.results[0].graphic.attributes : null;
    });

    // A shared link can also set the map position and zoom
    const x = parseFloat(urlSettings.get("x"));
    const y = parseFloat(urlSettings.get("y"));
    const z = parseFloat(urlSettings.get("z"));
    if (!isNaN(x) && !isNaN(y) && !isNaN(z)) {
        await mapElement.view.goTo({ center: [x, y], zoom: z }, { animate: false });
    }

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

        // A written description of what the map shows, also read out by screen readers
        // (the map element points to it with aria-describedby)
        let mostCommon = RATINGS[0];
        for (const rating of RATINGS) {
            if ((inFocus.get(rating) || 0) > (inFocus.get(mostCommon) || 0)) {
                mostCommon = rating;
            }
        }
        let summary = "The map shows " + view.label.toLowerCase() + " for " + areaName() + ". " +
            focusTotal.toLocaleString() + " of " + stateTotal.toLocaleString() + " Tennessee census tracts are in focus";
        if (needsHelpBox.checked) {
            summary += " (high risk and low community resilience only)";
        }
        summary += ".";
        if (focusTotal > 0) {
            summary += " The most common rating is " + mostCommon + " (" + percent(inFocus.get(mostCommon) || 0, focusTotal) + ").";
        }
        statsSummary.textContent = summary;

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

    // ---------- Share this view ----------
    // Builds a link with the current choices and map position, and copies it
    shareButton.addEventListener("click", async () => {
        const center = mapElement.view.center;
        const settings = new URLSearchParams({
            view: viewSelect.value,
            area: areaSelect.value,
            highlight: needsHelpBox.checked ? "1" : "0",
            x: center.longitude.toFixed(4),
            y: center.latitude.toFixed(4),
            z: mapElement.view.zoom.toFixed(2)
        });
        const pageAddress = window.location.href.split("?")[0].split("#")[0];
        const link = pageAddress + "?" + settings.toString();

        // Show the link so it can be copied by hand if automatic copying is not allowed
        shareLink.value = link;
        shareLink.hidden = false;
        shareLink.select();
        try {
            await navigator.clipboard.writeText(link);
            setStatus("Link copied. Anyone who opens it sees this view.");
        } catch (error) {
            setStatus("Copy the link below to share this view.");
        }
    });

    // ---------- Download image ----------
    // Takes a screenshot of the map, then draws a north arrow, the clicked tract's ratings,
    // and a caption with a title, legend and data credit.

    // North arrow in the top-right corner of the map. "size" is in screen pixels;
    // k scales it to the screenshot, which can have more pixels than the screen.
    function drawNorthArrow(context, centerX, top, k) {
        const size = 36 * k;
        context.save();
        context.translate(centerX, top + 24 * k + size / 2);
        // The map can be rotated (right-click and drag); turn the arrow with it
        context.rotate(mapElement.view.rotation * Math.PI / 180);

        // White backing circle so the arrow shows on any basemap
        context.fillStyle = "rgba(255, 255, 255, 0.85)";
        context.beginPath();
        context.arc(0, -6 * k, size * 0.85, 0, 2 * Math.PI);
        context.fill();

        // Arrow: left half filled, right half outlined
        context.lineWidth = 1.5 * k;
        context.strokeStyle = "#111111";
        context.fillStyle = "#111111";
        context.beginPath();
        context.moveTo(0, -size / 2);
        context.lineTo(-size / 4, size / 2);
        context.lineTo(0, size / 3);
        context.closePath();
        context.fill();
        context.beginPath();
        context.moveTo(0, -size / 2);
        context.lineTo(size / 4, size / 2);
        context.lineTo(0, size / 3);
        context.closePath();
        context.stroke();

        // The letter N above the point
        context.font = "bold " + 14 * k + "px Georgia, serif";
        context.textAlign = "center";
        context.fillText("N", 0, -size / 2 - 4 * k);
        context.restore();
    }

    // Splits text into lines no wider than maxWidth, using the context's current font
    function wrapText(context, text, maxWidth) {
        const words = text.split(" ");
        const lines = [];
        let line = words[0];
        for (const word of words.slice(1)) {
            if (context.measureText(line + " " + word).width <= maxWidth) {
                line += " " + word;
            } else {
                lines.push(line);
                line = word;
            }
        }
        lines.push(line);
        return lines;
    }

    // The clicked tract's main popup information, as lines of text
    function tractLines(attributes) {
        const lines = ["Census tract in " + attributes.COUNTY + " County"];
        if (typeof attributes.POPULATION === "number") {
            lines.push("Population: " + Math.round(attributes.POPULATION).toLocaleString());
        }
        for (const view of COMPOSITE_VIEWS) {
            lines.push(view.label + ": " + (attributes[view.field] || "No rating"));
        }
        return lines;
    }

    downloadButton.addEventListener("click", async () => {
        try {
            setStatus("Preparing the image...");
            const screenshot = await mapElement.view.takeScreenshot({ format: "png" });
            const mapImage = screenshot.data;
            // Screenshot pixels per screen pixel (more than 1 on high-resolution screens).
            // Every size below is in screen pixels and multiplied by k.
            const k = mapImage.width / mapElement.view.width;
            const view = currentView();
            const colors = PALETTES[view.palette];
            const width = mapImage.width;
            const margin = 12 * k;
            const textWidth = width - 2 * margin;
            const fonts = {
                title: "bold " + 18 * k + "px Georgia, serif",
                text: 14 * k + "px Georgia, serif",
                bold: "bold " + 14 * k + "px Georgia, serif",
                small: 12 * k + "px Georgia, serif"
            };

            // ----- 1. Work out the layout before drawing, because the caption's height
            // depends on how many lines the text wraps to on this screen width -----
            const measure = document.createElement("canvas").getContext("2d");

            let title = view.label + ": " + areaName();
            if (needsHelpBox.checked) {
                title += " (high risk, low resilience highlighted)";
            }
            measure.font = fonts.title;
            const titleLines = wrapText(measure, title, textWidth);

            // The tract box goes on the map if it fits to the left of the north arrow
            // (about 90 screen pixels wide); otherwise it goes in the caption, wrapped
            let tractOnMap = false;
            let tractCaptionLines = [];
            if (selectedTract) {
                const lines = tractLines(selectedTract);
                measure.font = fonts.text;
                const boxWidth = Math.max(...lines.map((line) => measure.measureText(line).width)) + 20 * k;
                if (boxWidth <= width - 110 * k) {
                    tractOnMap = true;
                } else {
                    tractCaptionLines = lines.flatMap((line) => wrapText(measure, line, textWidth));
                }
            }

            // Legend items placed left to right, starting a new row when one is full
            measure.font = fonts.text;
            const legendItems = [];
            let x = margin;
            let row = 0;
            RATINGS.forEach((rating, i) => {
                const itemWidth = 20 * k + measure.measureText(rating).width;
                if (x > margin && x + itemWidth > width - margin) {
                    row++;
                    x = margin;
                }
                legendItems.push({ rating: rating, color: colors[i], x: x, row: row });
                x += itemWidth + 18 * k;
            });
            const legendRows = row + 1;

            measure.font = fonts.small;
            const creditLines = wrapText(measure,
                "Data: FEMA National Risk Index, December 2025 (1.20.0). Not endorsed by FEMA.", textWidth);

            const titleLineHeight = 24 * k;
            const lineHeight = 20 * k;
            const smallLineHeight = 16 * k;
            const captionHeight = 12 * k +
                titleLines.length * titleLineHeight +
                (tractCaptionLines.length > 0 ? tractCaptionLines.length * lineHeight + 8 * k : 0) +
                legendRows * lineHeight + 8 * k +
                creditLines.length * smallLineHeight + 12 * k;

            // ----- 2. Draw -----
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = mapImage.height + captionHeight;
            const context = canvas.getContext("2d");
            context.putImageData(mapImage, 0, 0);

            drawNorthArrow(context, width - 40 * k, 0, k);

            // Tract box on the map, in the top-left corner
            if (tractOnMap) {
                const lines = tractLines(selectedTract);
                const padding = 10 * k;
                context.font = fonts.text;
                const boxWidth = Math.max(...lines.map((line) => context.measureText(line).width)) + 2 * padding;
                const boxHeight = lines.length * lineHeight + 2 * padding;
                context.fillStyle = "rgba(255, 255, 255, 0.9)";
                context.fillRect(padding, padding, boxWidth, boxHeight);
                context.strokeStyle = "#999999";
                context.lineWidth = 1 * k;
                context.strokeRect(padding, padding, boxWidth, boxHeight);
                context.fillStyle = "#111111";
                lines.forEach((line, i) => {
                    context.font = i === 0 ? fonts.bold : fonts.text;
                    context.fillText(line, 2 * padding, 2 * padding + (i + 0.75) * lineHeight);
                });
            }

            // White caption area under the map
            context.fillStyle = "#ffffff";
            context.fillRect(0, mapImage.height, width, captionHeight);
            context.fillStyle = "#111111";
            let y = mapImage.height + 12 * k;

            context.font = fonts.title;
            for (const line of titleLines) {
                y += titleLineHeight;
                context.fillText(line, margin, y - 6 * k);
            }

            if (tractCaptionLines.length > 0) {
                y += 8 * k;
                tractCaptionLines.forEach((line, i) => {
                    y += lineHeight;
                    context.font = i === 0 ? fonts.bold : fonts.text;
                    context.fillText(line, margin, y - 5 * k);
                });
            }

            // Legend: one color square and label per rating
            context.font = fonts.text;
            context.lineWidth = 1 * k;
            for (const item of legendItems) {
                const top = y + item.row * lineHeight + 3 * k;
                context.fillStyle = item.color;
                context.fillRect(item.x, top, 14 * k, 14 * k);
                context.strokeStyle = "#999999";
                context.strokeRect(item.x, top, 14 * k, 14 * k);
                context.fillStyle = "#111111";
                context.fillText(item.rating, item.x + 20 * k, top + 12 * k);
            }
            y += legendRows * lineHeight + 8 * k;

            context.font = fonts.small;
            for (const line of creditLines) {
                y += smallLineHeight;
                context.fillText(line, margin, y - 4 * k);
            }

            const download = document.createElement("a");
            download.href = canvas.toDataURL("image/png");
            download.download = "tennessee-hazard-map.png";
            download.click();
            setStatus("Image downloaded.");
        } catch (error) {
            console.error(error);
            setStatus("Could not create the image: " + error.message, true);
        }
    });

    await update();
}

main().catch((error) => {
    console.error(error);
    setStatus("The map could not be loaded: " + error.message, true);
});
