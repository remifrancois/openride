# OpenRide road library

The tracks are derived from [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) and distributed under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). [BRouter](https://brouter.de/brouter-web/) produced the road lines and elevation estimates. See [terrain credits](https://github.com/abrensch/brouter/issues/915). The arrays in `tracks/` contain longitude, latitude and elevation in metres. The data is separate from application code.

These are fixed indoor training routes. Some use a vehicle profile to trace a particular road, including causeways. They do not indicate outdoor bicycle access or current conditions. Reference lengths and climbs describe the requested editions. The app computes distance and ascent from the included geometry, which can differ by start, finish, terrain sampling and filtering.

The following links document the route inputs and zero-based inclusive sample ranges. Later edits to the underlying map can change the results. Keep stable route IDs tied to their existing geometry.

- [Afsluitdijk](https://brouter.de/brouter?lonlats=5.0486%2C52.9307%7C5.3304%2C53.0713&profile=car-fast&alternativeidx=0&format=geojson) · car-fast · vertices 0–145
- [Alpe d’Huez](https://brouter.de/brouter?lonlats=6.0337%2C45.0618%7C6.074%2C45.0955&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–920
- [Alto del Angliru](https://brouter.de/brouter?lonlats=-5.8808%2C43.2312%7C-5.941%2C43.2217&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 76–894
- [Flemish Ardennes](https://brouter.de/brouter?lonlats=3.607%2C50.8432%7C3.57838%2C50.8212%7C3.5178%2C50.7825%7C3.52979%2C50.76931%7C3.54723%2C50.78175%7C3.57957%2C50.81037%7C3.607%2C50.8432&profile=trekking&alternativeidx=0&format=geojson) · trekking · vertices 0–708
- [Trouée d’Arenberg](https://brouter.de/brouter?lonlats=3.4268%2C50.3827%7C3.4079%2C50.3985&profile=trekking&alternativeidx=0&format=geojson) · trekking · vertices 0–41
- [Atlantic Road](https://brouter.de/brouter?lonlats=7.29566%2C63.0049%7C7.43074%2C63.00992&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–253
- [Col d’Aubisque](https://brouter.de/brouter?lonlats=-0.425%2C42.9885%7C-0.3395%2C42.9766&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–1120
- [Bealach na Bà](https://brouter.de/brouter?lonlats=-5.6312%2C57.414%7C-5.7161%2C57.417&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–236
- [Big Sur Coast](https://brouter.de/brouter?lonlats=-121.7929%2C36.2339%7C-121.9245%2C36.4532&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 47–609
- [Blockhaus](https://brouter.de/brouter?lonlats=14.0391%2C42.2545%7C14.0315%2C42.1888%7C14.11381%2C42.14876&profile=trekking&alternativeidx=0&format=geojson) · trekking · vertices 0–1016
- [Mount Blue Sky](https://brouter.de/brouter?lonlats=-105.6034%2C39.6563%7C-105.6425%2C39.5893&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–885
- [Cime de la Bonette](https://brouter.de/brouter?lonlats=6.7489%2C44.418%7C6.8069%2C44.3216&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 118–1407
- [Box Hill](https://brouter.de/brouter?lonlats=-0.3254%2C51.2525%7C-0.3126%2C51.2492&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 45–136
- [Sa Calobra](https://brouter.de/brouter?lonlats=2.7971%2C39.8497%7C2.81799%2C39.82754&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–635
- [Cauberg](https://brouter.de/brouter?lonlats=5.8296%2C50.86235%7C5.8167%2C50.8586&profile=trekking&alternativeidx=0&format=geojson) · trekking · vertices 16–56
- [Champs-Élysées](https://brouter.de/brouter?lonlats=2.3208%2C48.8669%7C2.2967%2C48.8737%7C2.294%2C48.8744%7C2.295%2C48.8724%7C2.3208%2C48.8669&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–312
- [Chapman’s Peak Drive](https://brouter.de/brouter?lonlats=18.3641%2C-34.0485%7C18.3696%2C-34.1054&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–530
- [Cheddar Gorge](https://brouter.de/brouter?lonlats=-2.7735%2C51.2817%7C-2.7086%2C51.3004&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–313
- [Chianti White Roads](https://brouter.de/brouter?lonlats=11.3346%2C43.319%7C11.3234%2C43.3888%7C11.3755%2C43.4244%7C11.4064%2C43.388%7C11.397%2C43.35%7C11.3346%2C43.319&profile=trekking&alternativeidx=0&format=geojson) · trekking · vertices 0–1902
- [Cipressa and Poggio](https://brouter.de/brouter?lonlats=7.9592%2C43.8348%7C7.9324%2C43.8521%7C7.8897%2C43.8372%7C7.8247%2C43.8202%7C7.8079%2C43.8298%7C7.7751%2C43.8181&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–1191
- [Lagos de Covadonga](https://brouter.de/brouter?lonlats=-5.0543%2C43.3104%7C-4.9867%2C43.2739&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–763
- [Col de la Croix de Fer](https://brouter.de/brouter?lonlats=6.3405%2C45.2757%7C6.3044%2C45.2481%7C6.2036%2C45.2277&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 749–1808
- [Mount Diablo](https://brouter.de/brouter?lonlats=-121.9491%2C37.8209%7C-121.9148%2C37.8816&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–971
- [Etna from Nicolosi](https://brouter.de/brouter?lonlats=15.0252%2C37.6154%7C15.0002%2C37.6993&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–490
- [Passo Fedaia](https://brouter.de/brouter?lonlats=11.9997%2C46.4291%7C11.8883%2C46.4535&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–496
- [Colle delle Finestre](https://brouter.de/brouter?lonlats=7.0479%2C45.1363%7C7.0536%2C45.0724&profile=trekking&alternativeidx=0&format=geojson) · trekking · vertices 0–1181
- [Cap de Formentor](https://brouter.de/brouter?lonlats=3.0817%2C39.9087%7C3.212%2C39.9614&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–878
- [Mount Fuji Subaru Line](https://brouter.de/brouter?lonlats=138.7597%2C35.4849%7C138.7326%2C35.39433&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–689
- [Furkapass](https://brouter.de/brouter?lonlats=8.356%2C46.5621%7C8.4157%2C46.5726&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 77–571
- [Col du Galibier](https://brouter.de/brouter?lonlats=6.4296%2C45.1651%7C6.4078%2C45.0642&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–1012
- [Passo di Gavia](https://brouter.de/brouter?lonlats=10.5105%2C46.2574%7C10.4879%2C46.3434&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–868
- [Madonna del Ghisallo](https://brouter.de/brouter?lonlats=9.2612%2C45.9846%7C9.2661%2C45.9232&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–562
- [Passo Giau](https://brouter.de/brouter?lonlats=12.0392%2C46.4519%7C12.0533%2C46.4828&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–596
- [Senhora da Graça](https://brouter.de/brouter?lonlats=-7.9526%2C41.4119%7C-7.9167%2C41.4153&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–490
- [Grimselpass](https://brouter.de/brouter?lonlats=8.2248%2C46.705%7C8.3367%2C46.5612&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–1223
- [Grossglockner High Alpine Road](https://brouter.de/brouter?lonlats=12.825%2C47.2535%7C12.82391%2C47.11679%7C12.83142%2C47.12377&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–1251
- [Haleakalā](https://brouter.de/brouter?lonlats=-156.377%2C20.9153%7C-156.3345%2C20.8557%7C-156.3263%2C20.769%7C-156.2517%2C20.71&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 92–2078
- [Hardknott Pass](https://brouter.de/brouter?lonlats=-3.2142%2C54.3994%7C-3.1847%2C54.4033&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 12–163
- [Hautacam](https://brouter.de/brouter?lonlats=-0.068%2C43.0142%7C-0.0077%2C42.9746&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 74–865
- [Mur de Huy](https://brouter.de/brouter?lonlats=5.2348%2C50.5187%7C5.24701%2C50.51873%7C5.24673%2C50.5168%7C5.2484%2C50.5145&profile=trekking&alternativeidx=0&format=geojson) · trekking · vertices 7–113
- [Col d’Izoard](https://brouter.de/brouter?lonlats=6.65895%2C44.8926%7C6.73498%2C44.81966&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–1198
- [Col de Joux Plane](https://brouter.de/brouter?lonlats=6.7261%2C46.0832%7C6.7119%2C46.1326&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–710
- [Kitzbüheler Horn](https://brouter.de/brouter?lonlats=12.3866%2C47.4472%7C12.4291%2C47.46707&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 35–599
- [Tre Cime di Lavaredo](https://brouter.de/brouter?lonlats=12.2591%2C46.582%7C12.2958%2C46.6127&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 18–491
- [Mount Lemmon](https://brouter.de/brouter?lonlats=-110.7324%2C32.303%7C-110.7454%2C32.4232&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–1124
- [Alto de Letras](https://brouter.de/brouter?lonlats=-74.89395%2C5.19742%7C-75.03664%2C5.15166%7C-75.14261%2C5.13391%7C-75.32818%2C5.05007&profile=car-fast&alternativeidx=0&format=geojson) · car-fast · vertices 0–3619
- [Col de la Loze](https://brouter.de/brouter?lonlats=6.5338%2C45.455%7C6.5661%2C45.446%7C6.566%2C45.3985%7C6.6026%2C45.4076&profile=trekking&alternativeidx=0&format=geojson) · trekking · vertices 308–1597
- [Col de la Madeleine](https://brouter.de/brouter?lonlats=6.303%2C45.3545%7C6.3756%2C45.4356&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–1263
- [Passo del Mortirolo](https://brouter.de/brouter?lonlats=10.2562%2C46.259%7C10.2998%2C46.2475&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–616
- [Muur van Geraardsbergen](https://brouter.de/brouter?lonlats=3.884%2C50.7731%7C3.8908%2C50.7731&profile=trekking&alternativeidx=0&format=geojson) · trekking · vertices 10–59
- [Puerto de Navacerrada](https://brouter.de/brouter?lonlats=-4.0217%2C40.7156%7C-4.0045%2C40.7891&profile=car-fast&alternativeidx=0&format=geojson) · car-fast · vertices 0–491
- [Col de Peyresourde](https://brouter.de/brouter?lonlats=0.5904%2C42.7917%7C0.46308%2C42.80231&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–553
- [La Planche des Belles Filles](https://brouter.de/brouter?lonlats=6.7532%2C47.7539%7C6.7735%2C47.7674&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 8–213
- [Passo Pordoi](https://brouter.de/brouter?lonlats=11.771%2C46.4763%7C11.8117%2C46.4871&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–690
- [Puig Major](https://brouter.de/brouter?lonlats=2.7141%2C39.7747%7C2.786%2C39.8016&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–717
- [Coll de Rates](https://brouter.de/brouter?lonlats=-0.0643%2C38.7445%7C-0.05948%2C38.72361&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–359
- [Passo dello Stelvio](https://brouter.de/brouter?lonlats=10.5905%2C46.6182%7C10.4532%2C46.5286&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–1257
- [Teide from Vilaflor](https://brouter.de/brouter?lonlats=-16.6347%2C28.156%7C-16.6567%2C28.2126%7C-16.6269%2C28.253&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–833
- [Torre, Serra da Estrela](https://brouter.de/brouter?lonlats=-7.5066%2C40.2835%7C-7.6131%2C40.322&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–956
- [Col du Tourmalet](https://brouter.de/brouter?lonlats=-0.0032%2C42.8718%7C0.14476%2C42.90853&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–852
- [Gotthard Tremola](https://brouter.de/brouter?lonlats=8.613%2C46.5278%7C8.5685%2C46.5567&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–792
- [Trollstigen](https://brouter.de/brouter?lonlats=7.6955%2C62.5169%7C7.67111%2C62.49907%7C7.665%2C62.4543%7C7.6675%2C62.4303&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 37–623
- [Pico del Veleta](https://brouter.de/brouter?lonlats=-3.5741%2C37.1642%7C-3.3826%2C37.0944%7C-3.3666%2C37.055&profile=trekking&alternativeidx=0&format=geojson) · trekking · vertices 251–1993
- [Mont Ventoux](https://brouter.de/brouter?lonlats=5.17925%2C44.1241%7C5.2784%2C44.17396&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–831
- [Vršič Pass](https://brouter.de/brouter?lonlats=13.785%2C46.4842%7C13.7438%2C46.4353&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–715
- [Monte Zoncolan](https://brouter.de/brouter?lonlats=12.8664%2C46.4845%7C12.9241%2C46.5012&profile=fastbike&alternativeidx=0&format=geojson) · fastbike · vertices 0–554
