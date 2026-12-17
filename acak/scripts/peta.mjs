// Packs Natural Earth 110m countries (world-atlas) into the small module the acak globe draws from.
// usage: node acak/scripts/peta.mjs <absolute deps dir> acak/src/data/peta.ts
// The deps dir is any folder where `npm install d3-geo@3.1.2 topojson-client@3.1.0 world-atlas@2.0.2` was run: the site itself
// needs none of them, so they stay out of package.json.
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import path from "node:path";

const [depsDir, outFile] = process.argv.slice(2);
const load = createRequire(path.join(depsDir, "package.json"));
const d3 = load("d3-geo");
const topojson = load("topojson-client");
const world = load("world-atlas/countries-110m.json");

const GRID = 20; // points per degree
const geoms = world.objects.countries.geometries;
const features = topojson.feature(world, world.objects.countries).features;
const neighbors = topojson.neighbors(geoms);

// five inks, no two neighbours alike; Indonesia (5) and the ice (6) have their own
const hash = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const colour = new Array(geoms.length).fill(-1);
const order = geoms.map((_, i) => i).sort((a, b) => neighbors[b].length - neighbors[a].length);
for (const i of order) {
	if (geoms[i].id === "360") { colour[i] = 5; continue; }
	if (geoms[i].id === "010") { colour[i] = 6; continue; }
	const taken = new Set(neighbors[i].map((n) => colour[n]));
	const start = hash(geoms[i].properties.name) % 5;
	let pick = -1;
	for (let k = 0; k < 5 && pick < 0; k++) if (!taken.has((start + k) % 5)) pick = (start + k) % 5;
	colour[i] = pick < 0 ? start : pick;
}
let clashes = 0;
neighbors.forEach((ns, i) => ns.forEach((n) => { if (n > i && colour[n] === colour[i]) clashes++; }));

// arcs: absolute start, then one signed byte a step
const { scale, translate } = world.transform;
const bytes = [];
const push16 = (n) => { const v = n & 0xffff; bytes.push(v & 0xff, v >> 8); };
let points = 0;
const wrapped = new Set();
for (const arc of world.arcs) {
	let x = 0, y = 0;
	const pts = arc.map(([dx, dy]) => {
		x += dx; y += dy;
		const lon = x * scale[0] + translate[0];
		const lat = y * scale[1] + translate[1];
		// the file stops at 85.6° south: the last parallel becomes the pole, so the ice closes over it
		return [Math.round(lon * GRID), lat < -85.5 ? -90 * GRID : Math.round(lat * GRID)];
	});
	const steps = [];
	let [px, py] = pts[0];
	// a ring that crosses the 180° meridian jumps from one edge of the map to the other: take the short way round,
	// past the edge, or the jump becomes a line drawn right round the world
	let turn = 0;
	for (const [rawX, qy] of pts.slice(1)) {
		if (rawX + turn - px > 180 * GRID) turn -= 360 * GRID;
		else if (rawX + turn - px < -180 * GRID) turn += 360 * GRID;
		if (turn) wrapped.add(world.arcs.indexOf(arc));
		const qx = rawX + turn;
		const n = Math.max(1, Math.ceil(Math.max(Math.abs(qx - px), Math.abs(qy - py)) / 127));
		let cx = px, cy = py;
		for (let k = 1; k <= n; k++) {
			const nx = Math.round(px + ((qx - px) * k) / n);
			const ny = Math.round(py + ((qy - py) * k) / n);
			steps.push([nx - cx, ny - cy]);
			cx = nx; cy = ny;
		}
		px = qx; py = qy;
	}
	push16(steps.length);
	push16(pts[0][0]);
	push16(pts[0][1]);
	for (const [dx, dy] of steps) bytes.push(dx & 0xff, dy & 0xff);
	points += steps.length + 1;
}

const rings = geoms.map((g) => (g.type === "Polygon" ? g.arcs : g.type === "MultiPolygon" ? g.arcs.flat() : []));

// names shown once the globe is zoomed in: Indonesian name, and a place for it where the middle of the land is a poor one
const names = {
	643: ["Rusia", 96, 62], 156: ["Tiongkok", 103, 35], 356: ["India", 79, 22], 360: ["Indonesia", 114, -1.2], 458: ["Malaysia", 114.5, 4.2],
	104: ["Myanmar", 96.3, 21.5], 764: ["Thailand", 101.2, 15.6], 704: ["Vietnam", 111.2, 13.6], 608: ["Filipina", 124.5, 14.5], 392: ["Jepang", 139.5, 37.5],
	410: ["Korea Selatan", 128.2, 36.2], 496: ["Mongolia"], 398: ["Kazakhstan"], 364: ["Iran"], 682: ["Arab Saudi"], 586: ["Pakistan"], 4: ["Afganistan"],
	792: ["Turki"], 368: ["Irak"], 36: ["Australia"], 554: ["Selandia Baru", 172, -42.5], 598: ["Papua Nugini", 144.5, -6.4], 12: ["Aljazair"], 434: ["Libya"],
	818: ["Mesir"], 729: ["Sudan"], 148: ["Chad"], 562: ["Niger"], 466: ["Mali"], 478: ["Mauritania"], 566: ["Nigeria"], 231: ["Etiopia"], 180: ["RD Kongo"],
	24: ["Angola"], 710: ["Afrika Selatan"], 516: ["Namibia"], 834: ["Tanzania"], 404: ["Kenya"], 508: ["Mozambik"], 450: ["Madagaskar"], 894: ["Zambia"],
	504: ["Maroko"], 706: ["Somalia"], 250: ["Prancis", 2.4, 46.6], 724: ["Spanyol"], 276: ["Jerman"], 380: ["Italia", 12.6, 42.8], 826: ["Inggris", -1.6, 52.8],
	616: ["Polandia"], 804: ["Ukraina"], 752: ["Swedia"], 578: ["Norwegia", 9, 61], 246: ["Finlandia"], 124: ["Kanada", -105, 58], 840: ["Amerika Serikat", -98, 39.5],
	484: ["Meksiko"], 76: ["Brasil"], 32: ["Argentina"], 604: ["Peru"], 170: ["Kolombia"], 68: ["Bolivia"], 862: ["Venezuela"], 152: ["Cile", -70.6, -33], 304: ["Greenland"],
};
const labels = [];
features.forEach((f) => {
	const entry = names[Number(f.id)];
	if (!entry) return;
	const [lon, lat] = entry.length > 1 ? entry.slice(1) : d3.geoCentroid(f);
	labels.push([entry[0], Math.round(lon * 10) / 10, Math.round(lat * 10) / 10, Math.round(Math.sqrt(d3.geoArea(f)) * 1000)]);
});
const missing = Object.keys(names).filter((id) => !features.some((f) => Number(f.id) === Number(id)));

const base64 = Buffer.from(Uint8Array.from(bytes)).toString("base64");
const out = `// Natural Earth 110 m countries (public domain, via world-atlas), packed for the globe.
// Generated by acak/scripts/peta.mjs: change the script and run it again, not this file.
// arcs: borders stored once and shared by the two countries they part, on a grid of ${GRID} points a degree.
// Each arc is its step count, its first point (both as 16-bit numbers, low byte first), then one signed byte east and north a step.
export const arcBytes =
	"${base64}";

// one country: its colour (0 to 4 the map inks, 5 Indonesia, 6 ice), then its rings as arc numbers; ~n runs arc n backwards
// prettier-ignore
export const countries: [number, number[][]][] = ${JSON.stringify(geoms.map((_, i) => [colour[i], rings[i]]))};

// names for the zoomed-in globe: name, longitude, latitude, and the country's width in thousandths of the globe's radius
// prettier-ignore
export const countryNames: [string, number, number, number][] = ${JSON.stringify(labels)};
`;
writeFileSync(outFile, out);
console.log(`countries ${geoms.length}, arcs ${world.arcs.length}, points ${points}, colour clashes ${clashes}, labels ${labels.length}, missing ${missing.join(",") || "none"}`);
console.log(`arcs taken across the 180° meridian: ${[...wrapped].join(",") || "none"}`);
console.log(`module ${out.length} B raw, ${gzipSync(out, { level: 9 }).length} B gzip`);
