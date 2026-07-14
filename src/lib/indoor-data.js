// Block 1 floor plan data — room coordinates, floor polygons, and connection graph
// All positions are [lng, lat] absolute coordinates near Block 1 centroid ~ [77.4378, 12.8631]

const BLOCK_1_CENTER = [77.437756, 12.863065];

export const FLOOR_NAMES = ['Ground Floor', 'First Floor', 'Second Floor', 'Third Floor'];

export const BUILDING_FLOORS = {
	'Block 1': FLOOR_NAMES
};

// Room coordinates (entrance points) for Block 1
export const ROOM_COORDS = {
	'Accounts Office': [77.43615, 12.86245],
	'Staff Room': [77.43625, 12.86250],
	'Admin Block': [77.43620, 12.86255],
	'Conference Rooms': [77.43635, 12.86265],
	'Chemistry Lab': [77.43650, 12.86270],
	'Auditorium': [77.43600, 12.86280],
	'Library': [77.43640, 12.86285],
	'Principal Office': [77.43630, 12.86290],
	'MBA Library': [77.43655, 12.86295]
};

export const FLOOR_ROOMS = {
	'Block 1': {
		'Ground Floor': ['Accounts Office', 'Staff Room', 'Admin Block'],
		'First Floor': ['Conference Rooms', 'Chemistry Lab'],
		'Second Floor': ['Auditorium', 'Library'],
		'Third Floor': ['Principal Office', 'MBA Library']
	}
};

// Room-to-room adjacency graph for indoor routing
// Each entry: [roomA, roomB, distanceInMeters]
export const ROOM_CONNECTIONS = {
	'Block 1': [
		// Ground Floor
		['Accounts Office', 'Staff Room', 12],
		['Staff Room', 'Admin Block', 8],
		['Accounts Office', 'Admin Block', 18],
		// First Floor
		['Conference Rooms', 'Chemistry Lab', 15],
		// Second Floor
		['Auditorium', 'Library', 25],
		// Third Floor
		['Principal Office', 'MBA Library', 10],
		// Vertical connections (stairs)
		['Accounts Office', 'Conference Rooms', 6],
		['Staff Room', 'Conference Rooms', 8],
		['Admin Block', 'Conference Rooms', 10],
		['Conference Rooms', 'Auditorium', 6],
		['Chemistry Lab', 'Library', 8],
		['Auditorium', 'Principal Office', 6],
		['Library', 'MBA Library', 8],
		// Cross-floor shortcuts
		['Accounts Office', 'Auditorium', 12],
		['Admin Block', 'Principal Office', 14]
	]
};

// Floor outline polygons for Block 1 (simplified from geojson)
export const FLOOR_POLYGONS = {
	'Block 1': [
		[77.437756, 12.863125],
		[77.437757, 12.863119],
		[77.437756, 12.863110],
		[77.437756, 12.863104],
		[77.437758, 12.863100],
		[77.437759, 12.863095],
		[77.437759, 12.863091],
		[77.437759, 12.863087],
		[77.437759, 12.863084],
		[77.437759, 12.863081],
		[77.437757, 12.863074],
		[77.437756, 12.863069],
		[77.437755, 12.863063],
		[77.437755, 12.863057],
		[77.437755, 12.863052],
		[77.437755, 12.863048],
		[77.437755, 12.863045],
		[77.437755, 12.863042],
		[77.437755, 12.863037],
		[77.437754, 12.863030],
		[77.437819, 12.862999],
		[77.437735, 12.862789],
		[77.437938, 12.862696],
		[77.438026, 12.862909],
		[77.438058, 12.862905],
		[77.438163, 12.863117],
		[77.438143, 12.863126],
		[77.438244, 12.863355],
		[77.438063, 12.863451],
		[77.438001, 12.863404],
		[77.437923, 12.863246],
		[77.437919, 12.863249],
		[77.437911, 12.863250],
		[77.437907, 12.863252],
		[77.437901, 12.863255],
		[77.437895, 12.863257],
		[77.437890, 12.863258],
		[77.437887, 12.863259],
		[77.437883, 12.863259],
		[77.437876, 12.863260],
		[77.437870, 12.863259],
		[77.437864, 12.863260],
		[77.437860, 12.863260],
		[77.437856, 12.863261],
		[77.437850, 12.863261],
		[77.437847, 12.863261],
		[77.437841, 12.863261],
		[77.437824, 12.863249],
		[77.437756, 12.863125]
	]
};

// Dijkstra-based shortest path finder
export function findIndoorRoute(building, fromRoom, toRoom) {
	const edges = ROOM_CONNECTIONS[building];
	if (!edges) return null;
	if (fromRoom === toRoom) return [fromRoom];

	const graph = {};
	for (const [a, b, dist] of edges) {
		if (!graph[a]) graph[a] = [];
		if (!graph[b]) graph[b] = [];
		graph[a].push({ node: b, dist });
		graph[b].push({ node: a, dist });
	}

	const dist = {};
	const prev = {};
	const visited = new Set();
	const pq = [[0, fromRoom]];
	dist[fromRoom] = 0;

	while (pq.length) {
		pq.sort((a, b) => a[0] - b[0]);
		const [d, u] = pq.shift();
		if (visited.has(u)) continue;
		visited.add(u);
		if (u === toRoom) break;

		for (const { node: v, dist: w } of (graph[u] || [])) {
			const alt = d + w;
			if (dist[v] === undefined || alt < dist[v]) {
				dist[v] = alt;
				prev[v] = u;
				pq.push([alt, v]);
			}
		}
	}

	if (prev[toRoom] === undefined) return null;

	const path = [];
	let curr = toRoom;
	while (curr !== undefined) {
		path.unshift(curr);
		curr = prev[curr];
	}
	return path;
}
