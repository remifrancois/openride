# OpenRide courses

These JSON files are ordered arrays of `[longitude, latitude, elevation in metres]` in WGS84. They make the road line, the elevation profile and the ride simulation available without calling a routing or terrain service.

The route geometry is derived from [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) and distributed here under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The data files are separate from the application source. Generated using [BRouter](https://brouter.de/brouter-web/) by Arndt Brenschede. Elevations are BRouter terrain estimates. See its credits for [CGIAR-CSI SRTM](https://srtm.csi.cgiar.org/) and the [routing data release notes](https://github.com/abrensch/brouter/issues/915).

## Route sources

- [alpe](https://brouter.de/brouter?lonlats=6.03963,45.066496%7C6.07016,45.09243&profile=fastbike&alternativeidx=0&format=geojson)
- [central-park](https://brouter.de/brouter?lonlats=-73.976703,40.767203%7C-73.95734,40.789722%7C-73.955618,40.79572%7C-73.969174,40.782852%7C-73.978471,40.770812%7C-73.976703,40.767203&profile=fastbike&alternativeidx=0&format=geojson)
- [coastal](https://brouter.de/brouter?lonlats=-121.900517,36.358301%7C-121.924576,36.453168&profile=fastbike&alternativeidx=0&format=geojson)
- [annecy](https://brouter.de/brouter?lonlats=6.133906,45.895068%7C6.20325,45.82777%7C6.21994,45.79465%7C6.22807,45.7722&profile=trekking&alternativeidx=0&format=geojson) uses the lakeside section through vertex 282.
- [rotterdam](https://brouter.de/brouter?lonlats=4.529674,51.908447%7C4.512753,51.909211&profile=trekking&alternativeidx=0&format=geojson) uses the cycleway from vertex 18 through 87.

Only the ordered coordinate and elevation triples are retained. The player interpolates the profile by distance and smooths nearby readings for indoor training. The lines do not provide outdoor navigation or current road conditions. Never refresh them automatically. Road edits can change the course, segment distances and personal best comparisons.
