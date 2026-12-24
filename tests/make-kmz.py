# synthetic Pilot 2 routes (made-up coordinates) covering good, warning and must-refuse cases
import zipfile,os
D=os.path.join(os.path.dirname(os.path.abspath(__file__)),'kmz'); os.makedirs(D,exist_ok=True)
W='xmlns="http://www.opengis.net/kml/2.2" xmlns:wpml="http://www.dji.com/wpmz/1.0.6"'
def pm(i,lon,lat,h,t):
    hh=f'<wpml:height>{h}</wpml:height><wpml:useGlobalHeight>0</wpml:useGlobalHeight>' if t else f'<wpml:executeHeight>{h}</wpml:executeHeight><wpml:waypointSpeed>5</wpml:waypointSpeed>'
    return f'<Placemark><Point><coordinates>{lon},{lat}</coordinates></Point><wpml:index>{i}</wpml:index>{hh}</Placemark>'
def mk(name,pts,tpts=None,tm='relativeToStartPoint',wm='relativeToStartPoint',typ='waypoint',only=None):
    tpts=tpts or pts
    mc='<wpml:missionConfig><wpml:droneInfo><wpml:droneEnumValue>100</wpml:droneEnumValue><wpml:droneSubEnumValue>1</wpml:droneSubEnumValue></wpml:droneInfo></wpml:missionConfig>'
    T=f'<?xml version="1.0"?><kml {W}><Document>{mc}<Folder><wpml:templateType>{typ}</wpml:templateType><wpml:templateId>0</wpml:templateId><wpml:waylineCoordinateSysParam><wpml:heightMode>{tm}</wpml:heightMode></wpml:waylineCoordinateSysParam><wpml:autoFlightSpeed>5</wpml:autoFlightSpeed>'+''.join(pm(*p,1) for p in tpts)+'</Folder></Document></kml>'
    L=f'<?xml version="1.0"?><kml {W}><Document>{mc}<Folder><wpml:templateId>0</wpml:templateId><wpml:executeHeightMode>{wm}</wpml:executeHeightMode><wpml:waylineId>0</wpml:waylineId><wpml:autoFlightSpeed>5</wpml:autoFlightSpeed>'+''.join(pm(*p,0) for p in pts)+'</Folder></Document></kml>'
    with zipfile.ZipFile(f'{D}/{name}.kmz','w',zipfile.ZIP_DEFLATED) as z:
        if only!='w': z.writestr('wpmz/template.kml',T)
        if only!='t': z.writestr('wpmz/waylines.wpml',L)
g=[(i,round(-100.1+i*0.0007*(1 if i%2 else 1.3),7),round(40.2+(i%4)*0.0006,7),30+(i%3)*6.5) for i in range(12)]
mk('good varied',g); mk('one height',[(i,a,b,45.72) for i,a,b,h in g])
mk('sea level',[(i,a,b,h+300) for i,a,b,h in g],[(i,a,b,h+330) for i,a,b,h in g],tm='EGM96',wm='WGS84')
mk('heights differ',g,[(i,a,b,h+(5 if i==4 else 0)) for i,a,b,h in g]); mk('over 400 ft',[(i,a,b,h+110) for i,a,b,h in g])
mk('missing waypoint',[p for p in g if p[0]!=5]); mk('mapping',g,typ='mapping2d'); mk('one file only',g,only='t'); mk('zero zero',[(0,0,0,30)]+g[1:])
d=bytearray(open(D+'/good varied.kmz','rb').read()); d[120]^=255; open(D+'/damaged.kmz','wb').write(d); open(D+'/not a route.kmz','wb').write(b'hello')
