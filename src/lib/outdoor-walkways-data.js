/** Surveyed outdoor walkway segments — [lng, lat] GeoJSON order. */
export const OUTDOOR_WALKWAYS = [
		// Devdan / Architecture north approach to road spine
		[
			[77.439448, 12.860451],
			[77.439461, 12.860514],
			[77.439455, 12.860787],
			[77.439411, 12.861033],
			[77.439349, 12.861418],
			[77.439338, 12.861684],
			[77.439335, 12.862048]
		],
		// Block 3 outdoor / south road ↔ Block 4 main-road entrance
		[
			[77.438869, 12.862155],
			[77.4390009593243, 12.862190490837941],
			[77.43909279950724, 12.862144807509239]
		],
		// Block 3 outdoor north approach ↔ Block 4 Block-3-side entrance
		[
			[77.438869, 12.862155],
			[77.438914, 12.862371],
			[77.438971, 12.862504],
			[77.439006, 12.862593],
			[77.43903555943622, 12.862557927710295]
		],
		// Indoor corridor Block 3 ↔ Block 4 Block-3-side entrance
		[
			[77.43870685839771, 12.862824168515363],
			[77.43903555943622, 12.862557927710295]
		],
		// Link the two Block 4 doors outdoors (parallel strip)
		[
			[77.43903555943622, 12.862557927710295],
			[77.4390009593243, 12.862190490837941],
			[77.43909279950724, 12.862144807509239]
		],
		// West outdoor approach toward Block 1 / north campus
		[
			[77.43798, 12.862531],
			[77.438039, 12.862602],
			[77.438163, 12.862889],
			[77.438215, 12.863016],
			[77.438351, 12.863312]
		],
		// South road → amphitheatre / west campus connector
		[
			[77.438869, 12.862155],
			[77.438786, 12.861955],
			[77.438694, 12.861726],
			[77.438339, 12.861498],
			[77.438067, 12.861475],
			[77.437782, 12.861692],
			[77.437544, 12.861836]
		],
		// West loop including Block 1 outdoor front
		[
			[77.436153, 12.862577],
			[77.437219, 12.862267],
			[77.437312, 12.862167],
			[77.43717, 12.861685],
			[77.437098, 12.861495],
			[77.436955, 12.86083],
			[77.436999, 12.86065],
			[77.437181, 12.860551],
			[77.437313, 12.860545],
			[77.437417, 12.860658],
			[77.437453, 12.860797],
			[77.437505, 12.861074],
			[77.437461, 12.861267],
			[77.437511, 12.861524],
			[77.437572, 12.861725],
			[77.437544, 12.861838],
			[77.437313, 12.862162],
			[77.437291, 12.862315],
			[77.437425, 12.862771]
		],
		// Amphitheatre / mid-campus outdoor link (surveyed)
		[
			[77.438693, 12.861725],
			[77.438935, 12.861527],
			[77.439054, 12.861267],
			[77.439245, 12.861146],
			[77.439583, 12.861014],
			[77.439801, 12.860975],
			[77.439934, 12.86095]
		],
		// Amphitheatre N–S approach path (surveyed)
		[
			[77.438067, 12.86061],
			[77.438065, 12.861053],
			[77.438083, 12.861471]
		],
		// Devdan access road → turn LEFT onto amphitheatre mid-campus path
		// (do not continue straight north to the Block 3/4 road first)
		[
			[77.439411, 12.861033],
			[77.439245, 12.861146]
		],
		[
			[77.439349, 12.861418],
			[77.439054, 12.861267]
		],
		// Join mid-campus west end to south-road / amphitheatre network (near-duplicate vertices)
		[
			[77.438693, 12.861725],
			[77.438694, 12.861726]
		],
		[
			[77.438339, 12.861498],
			[77.438083, 12.861471]
		],
		[
			[77.438083, 12.861471],
			[77.438067, 12.861475]
		],
		// Amphitheatre destination stubs
		[
			[77.438083, 12.861471],
			[77.43805, 12.8617]
		],
		[
			[77.438065, 12.861053],
			[77.438, 12.861088]
		],
		[
			[77.438067, 12.861475],
			[77.437986, 12.861375]
		],
		// Short outdoor connectors between surveyed path ends
		[
			[77.439335, 12.862048],
			[77.43909279950724, 12.862144807509239]
		],
		[
			[77.439335, 12.862048],
			[77.43903555943622, 12.862557927710295]
		],
		[
			[77.439335, 12.862048],
			[77.438869, 12.862155]
		],
		[
			[77.438869, 12.862155],
			[77.43798, 12.862531]
		],
		[
			[77.43798, 12.862531],
			[77.437425, 12.862771]
		],
		// Connect outdoor network to Block 1's real south entrance (not the NH pin)
		[
			[77.43798, 12.862531],
			[77.43794, 12.86270]
		],
		[
			[77.438163, 12.862889],
			[77.43794, 12.86270]
		],
		[
			[77.437425, 12.862771],
			[77.43794, 12.86270]
		],
		[
			[77.438351, 12.863312],
			[77.43794, 12.86270]
		],
		// Direct west/NH approach → Block 1 (avoid walking the long south U-loop)
		[
			[77.436153, 12.862577],
			[77.437219, 12.862267],
			[77.43794, 12.86270]
		],
		[
			[77.436625, 12.862625],
			[77.437219, 12.862267]
		],
		// NH / west approach → Block 2 & 3 outdoor without reverse looping
		[
			[77.43794, 12.86270],
			[77.438039, 12.862602],
			[77.438163, 12.862889],
			[77.43819739350108, 12.862987292549626]
		],
		[
			[77.43794, 12.86270],
			[77.43798, 12.862531],
			[77.438869, 12.862155]
		],
		[
			[77.439448, 12.860451],
			[77.43856050186861, 12.860465099951014]
		], // Devdan ↔ Architecture outdoor
		[
			[77.43909279950724, 12.862144807509239],
			[77.4390009593243, 12.862190490837941]
		],
		// Close remaining near-miss gaps between surveyed endpoints
		[
			[77.438083, 12.861471],
			[77.437986, 12.861375]
		],
		[
			[77.438869, 12.862155],
			[77.43909279950724, 12.862144807509239]
		],
		[
			[77.438067, 12.861475],
			[77.43805, 12.8617]
		],
		// South spine: Architecture / Chapel / PU ↔ Devdan (surveyed)
		[
			[77.437416, 12.860652],
			[77.437507, 12.860678],
			[77.437651, 12.86065],
			[77.437925, 12.860624],
			[77.438834, 12.860544],
			[77.439443, 12.860458],
			[77.439667, 12.860383],
			[77.439767, 12.860344],
			[77.439819, 12.860332]
		],
		[
			[77.437416, 12.860652],
			[77.437313, 12.860545]
		],
		[
			[77.437702, 12.860101],
			[77.437925, 12.860624]
		],
		// MBA canteen approach (surveyed)
		[
			[77.437791, 12.862619],
			[77.437794, 12.862445],
			[77.437681, 12.862067],
			[77.437576, 12.861816]
		],
		[
			[77.437791, 12.862619],
			[77.43779, 12.86279]
		],
		[
			[77.437576, 12.861816],
			[77.437544, 12.861836]
		],
		// Devdan → North Canteen (surveyed)
		[
			[77.439449, 12.860457],
			[77.439449, 12.860253],
			[77.439263, 12.859605]
		],
		[
			[77.439263, 12.859605],
			[77.43921733062979, 12.859661471841568]
		],
		[
			[77.439448, 12.860451],
			[77.439449, 12.860457]
		],
		// Main east–west campus road past Open Auditorium / CCD / Juice / Block 6
		[
			[77.437428, 12.862783],
			[77.438135, 12.862461],
			[77.438495, 12.86232],
			[77.438861, 12.862157],
			[77.439282, 12.86204],
			[77.439351, 12.862039],
			[77.439436, 12.862024],
			[77.439526, 12.862039],
			[77.439564, 12.862147],
			[77.439867, 12.862065],
			[77.440117, 12.861989]
		],
		[
			[77.438495, 12.86232],
			[77.438488, 12.862438]
		], // Open Auditorium
		[
			[77.438861, 12.862157],
			[77.438869, 12.862155]
		],
		[
			[77.439351, 12.862039],
			[77.439335, 12.862048]
		],
		[
			[77.439436, 12.862024],
			[77.439376, 12.861939]
		], // CCD
		[
			[77.439564, 12.862147],
			[77.439539, 12.862179]
		], // Juice World
		[
			[77.439867, 12.862065],
			[77.43986090198837, 12.862134370829297]
		], // Block 6
		[
			[77.438694, 12.861726],
			[77.4386973525436, 12.861955453436156]
		], // Block 5
		// Laundry / east connector stubs
		[
			[77.439869, 12.860547],
			[77.441665, 12.859788]
		],
		[
			[77.439869, 12.860547],
			[77.44029991223346, 12.860543805499224]
		],
		[
			[77.439461, 12.860514],
			[77.439869, 12.860547]
		],
		// University Main Gate (exit / entry) ↔ west campus walkway network
		[
			[77.43491, 12.863846],
			[77.43545, 12.86335],
			[77.436153, 12.862577]
		],
		[
			[77.43491, 12.863846],
			[77.436625, 12.862625]
		]
	];

/**
 * Road class per OUTDOOR_WALKWAYS index.
 * Used by weighted Dijkstra to prefer main corridors over indoor / side shortcuts.
 * @typedef {'main'|'access'|'service'|'indoor'} WalkwayClass
 * @type {WalkwayClass[]}
 */
export const WALKWAY_CLASSES = [
	'main', // 0 Devdan → main road
	'main', // 1 Block 4 main-road approach
	'service', // 2 Block 4 Block-3-side outdoor approach
	'indoor', // 3 Indoor corridor Block 3 ↔ Block 4
	'access', // 4 Between Block 4 doors
	'access', // 5 West outdoor toward Block 1
	'main', // 6 South road ↔ amphitheatre
	'access', // 7 West loop Block 1
	'access', // 8 Amphitheatre mid-campus
	'access', // 9 Amphitheatre N–S
	'access', // 10 Devdan left-turn
	'access', // 11 Devdan left-turn
	'access', // 12 connector
	'access', // 13 connector
	'access', // 14 connector
	'access', // 15 amphitheatre stub
	'access', // 16 amphitheatre stub
	'access', // 17 amphitheatre stub
	'access', // 18 spine → main-road door
	'service', // 19 spine → Block-3-side door
	'access', // 20 spine → south-road junction
	'access', // 21 west connector
	'access', // 22 west connector
	'access', // 23 Block 1 entrance
	'access', // 24 Block 1 entrance
	'access', // 25 Block 1 entrance
	'access', // 26 Block 1 entrance
	'main', // 27 NH / west → Block 1 direct
	'access', // 28 connector
	'access', // 29 NH → Block 2/3
	'access', // 30 Block 1 → south road
	'access', // 31 Devdan ↔ Architecture
	'access', // 32 Block 4 door stub
	'access', // 33 connector
	'access', // 34 connector
	'access', // 35 connector
	'main', // 36 South spine Chapel / Architecture / Devdan
	'access', // 37 south spine join
	'access', // 38 Chapel approach
	'access', // 39 MBA canteen
	'access', // 40 MBA canteen
	'access', // 41 MBA canteen
	'access', // 42 North Canteen
	'access', // 43 North Canteen
	'access', // 44 North Canteen join
	'main', // 45 Main east–west campus road
	'access', // 46 Open Auditorium stub
	'access', // 47 join to junction
	'access', // 48 join to spine
	'access', // 49 CCD stub
	'access', // 50 Juice stub
	'access', // 51 Block 6 stub
	'access', // 52 Block 5 stub
	'service', // 53 Laundry long east connector
	'access', // 54 Laundry
	'access', // 55 Devdan → laundry spine
	'main', // 56 Main Gate ↔ west loop
	'main' // 57 Main Gate ↔ KNS / Bandstand
];

/** @type {Record<WalkwayClass, number>} */
export const WALKWAY_COST_MULTIPLIERS = {
	main: 1,
	access: 1.15,
	service: 2.5,
	indoor: 4
};

/** @param {number} index @returns {WalkwayClass} */
export function getWalkwayClass(index) {
	return WALKWAY_CLASSES[index] || 'access';
}

/** @param {WalkwayClass|string|undefined} cls */
export function getWalkwayCostMultiplier(cls) {
	return WALKWAY_COST_MULTIPLIERS[cls] || WALKWAY_COST_MULTIPLIERS.access;
}