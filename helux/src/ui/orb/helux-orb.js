/* HELUX galactic orb (live, animated) — v4 adds setLevel(0..1) so the rings follow the voice.
   Helix galactic orb — same look as the Lifestyle 6 Level 10 Helix (three.js r128). */
(function(){
function mount(cv,opt){
 opt=opt||{};var T=window.THREE;if(!T||!cv)return null;
 var R=new T.WebGLRenderer({canvas:cv,antialias:true,alpha:!!opt.bare,premultipliedAlpha:false});R.setPixelRatio(Math.min(2,window.devicePixelRatio||1));R.setClearColor(0,opt.bare?0:1);
 var S=new T.Scene(),C=new T.PerspectiveCamera(50,1,.1,900);C.position.set(0,0,60);
 function size(){var w=cv.clientWidth||390,h=cv.clientHeight||844;R.setSize(w,h,false);C.aspect=w/h;C.updateProjectionMatrix()}size();
 try{new ResizeObserver(size).observe(cv)}catch(e){}
 var gt=(function(){var c=document.createElement('canvas');c.width=c.height=128;var x=c.getContext('2d'),g=x.createRadialGradient(64,64,0,64,64,64);g.addColorStop(0,'rgba(255,255,255,1)');g.addColorStop(.2,'rgba(255,255,255,.65)');g.addColorStop(.5,'rgba(255,255,255,.15)');g.addColorStop(1,'rgba(255,255,255,0)');x.fillStyle=g;x.fillRect(0,0,128,128);return new T.CanvasTexture(c)})();
 var add=T.AdditiveBlending;
 function glow(col,sc,op){var s=new T.Sprite(new T.SpriteMaterial({map:gt,color:col,blending:add,transparent:true,depthWrite:false,opacity:op}));s.scale.set(sc,sc,1);return s}
 function points(n,fn,sz,op){var p=new Float32Array(n*3),c=new Float32Array(n*3),col=new T.Color();for(var i=0;i<n;i++){var v=fn(i);p[i*3]=v[0];p[i*3+1]=v[1];p[i*3+2]=v[2];col.set(v[3]);c[i*3]=col.r;c[i*3+1]=col.g;c[i*3+2]=col.b}
  var g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(p,3));g.setAttribute('color',new T.BufferAttribute(c,3));
  return new T.Points(g,new T.PointsMaterial({size:sz,map:gt,vertexColors:true,transparent:true,opacity:op,blending:add,depthWrite:false}))}
 var NOISE='vec3 m289(vec3 x){return x-floor(x*(1./289.))*289.;}vec4 m289(vec4 x){return x-floor(x*(1./289.))*289.;}vec4 prm(vec4 x){return m289(((x*34.)+1.)*x);}vec4 tis(vec4 r){return 1.79284291400159-.85373472095314*r;}'+
 'float snoise(vec3 v){const vec2 C=vec2(1./6.,1./3.);const vec4 D=vec4(0.,.5,1.,2.);vec3 i=floor(v+dot(v,C.yyy));vec3 x0=v-i+dot(i,C.xxx);vec3 g=step(x0.yzx,x0.xyz);vec3 l=1.-g;vec3 i1=min(g.xyz,l.zxy);vec3 i2=max(g.xyz,l.zxy);vec3 x1=x0-i1+C.xxx;vec3 x2=x0-i2+C.yyy;vec3 x3=x0-D.yyy;i=m289(i);'+
 'vec4 p=prm(prm(prm(i.z+vec4(0.,i1.z,i2.z,1.))+i.y+vec4(0.,i1.y,i2.y,1.))+i.x+vec4(0.,i1.x,i2.x,1.));float n_=.142857142857;vec3 ns=n_*D.wyz-D.xzx;vec4 j=p-49.*floor(p*ns.z*ns.z);vec4 x_=floor(j*ns.z);vec4 y_=floor(j-7.*x_);vec4 x=x_*ns.x+ns.yyyy;vec4 y=y_*ns.x+ns.yyyy;vec4 h=1.-abs(x)-abs(y);'+
 'vec4 b0=vec4(x.xy,y.xy);vec4 b1=vec4(x.zw,y.zw);vec4 s0=floor(b0)*2.+1.;vec4 s1=floor(b1)*2.+1.;vec4 sh=-step(h,vec4(0.));vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy;vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;vec3 p0=vec3(a0.xy,h.x);vec3 p1=vec3(a0.zw,h.y);vec3 p2=vec3(a1.xy,h.z);vec3 p3=vec3(a1.zw,h.w);'+
 'vec4 nm=tis(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));p0*=nm.x;p1*=nm.y;p2*=nm.z;p3*=nm.w;vec4 m=max(.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.);m=m*m;return 42.*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));}';
 var VS='uniform float uT,uI;varying vec3 vN,vV,vP;'+NOISE+'void main(){vP=normalize(position)*1.6;float d=snoise(vP*1.3+vec3(0.,uT*.4,0.))*(.04+.06*uI);vec3 pos=position*(1.+d);vN=normalize(normalMatrix*normal);vec4 mv=modelViewMatrix*vec4(pos,1.);vV=normalize(-mv.xyz);gl_Position=projectionMatrix*mv;}';
 var FS='uniform float uT,uI;uniform vec3 uC;varying vec3 vN,vV,vP;'+NOISE+'void main(){float fr=pow(1.-max(dot(vN,vV),0.),2.4);float n=snoise(vP+vec3(0.,uT*.35,uT*.2));float n2=snoise(vP*2.6-vec3(uT*.6,0.,uT*.3));float fil=pow(max(1.-abs(n2)*3.2,0.),6.);'+
 'vec3 deep=uC*.18;vec3 c=mix(deep,uC,smoothstep(-.3,.9,n));c+=mix(uC,vec3(1.),.5)*fil*(.45+.7*uI);c+=uC*fr*2.2+vec3(1.)*pow(fr,4.)*.6;float core=pow(max(dot(vN,vV),0.),3.);c*=1.-core*.55;gl_FragColor=vec4(c*(.7+.4*uI),1.);}';
 var SVS='varying vec3 vN,vV,vP;void main(){vN=normalize(normalMatrix*normal);vec4 mv=modelViewMatrix*vec4(position,1.);vV=normalize(-mv.xyz);vP=position;gl_Position=projectionMatrix*mv;}';
 var SFS='uniform vec3 uC;uniform float uI;varying vec3 vN,vV,vP;void main(){float f=pow(1.-abs(dot(vN,vV)),3.);gl_FragColor=vec4(uC*f*(1.2+uI),f);}';
 var col=opt.color||'#D22630',R0=5.2,g=new T.Group(),u={uT:{value:0},uI:{value:.4},uC:{value:new T.Color(col)}};
 g.add(new T.Mesh(new T.SphereGeometry(R0*.62,64,64),new T.ShaderMaterial({uniforms:u,vertexShader:VS,fragmentShader:FS})));
 g.add(new T.Mesh(new T.SphereGeometry(R0*.78,48,48),new T.ShaderMaterial({uniforms:u,vertexShader:SVS,fragmentShader:SFS,transparent:true,blending:add,depthWrite:false})));
 var EN=120,eg=new T.BufferGeometry();eg.setAttribute('position',new T.BufferAttribute(new Float32Array(EN*3),3));
 var el=new T.Points(eg,new T.PointsMaterial({color:col,size:R0*.12,map:gt,transparent:true,opacity:.95,blending:add,depthWrite:false}));g.add(el);
 var orbits=[0,1,2].map(function(i){return {q:new T.Quaternion().setFromEuler(new T.Euler(.9+i*1.1,.4+i*.8,i*1.3)),r:R0*(1.05+i*.16),sp:(.5+i*.25)*(i%2?-1:1),ph:i*2.1}});
 var rs=[],cols=[col,'#ffffff',col];
 for(var i=0;i<4;i++){var geo=new T.BufferGeometry();geo.setAttribute('position',new T.BufferAttribute(new Float32Array(160*3),3));
  var ln=new T.LineLoop(geo,new T.LineBasicMaterial({color:cols[i%3],transparent:true,opacity:.45,blending:add,depthWrite:false}));
  ln.rotation.set(.7+i*.9,.3+i*1.3,0);ln.userData={f:2+i%5,sp:(i%2?1:-1)*(.6+i*.25),ph:i*1.7,ax:new T.Vector3(Math.sin(i*2.1),Math.cos(i*1.3),Math.sin(i*.7)).normalize(),rot:.22+i*.08};g.add(ln);rs.push(ln)}
 var halo=glow(col,R0*(opt.bare?4.2:2.7),.35);g.add(halo);
 var tag=(function(){var c=document.createElement('canvas');var SQ=!!opt.square;c.width=1024;c.height=SQ?1024:256;var x=c.getContext('2d');x.font='700 '+(opt.fontPx||150)+'px "Space Grotesk", Rajdhani, sans-serif';x.textAlign='center';x.textBaseline='middle';var sp=(opt.label||'HELUX').split('').join('\u200a');var Y=SQ?540:128,fp=(opt.fontPx||150);x.fillStyle='rgba(0,0,0,.4)';x.shadowColor='rgba(0,0,0,.5)';x.shadowBlur=fp*.08;x.fillText(sp,512-fp*.015,Y-fp*.025);var gr=x.createLinearGradient(0,Y-fp*.5,0,Y+fp*.5);var tc=new T.Color(col).lerp(new T.Color('#ffffff'),.55),ts='rgba('+Math.round(tc.r*255)+','+Math.round(tc.g*255)+','+Math.round(tc.b*255)+',';gr.addColorStop(0,'rgba(255,255,255,.95)');gr.addColorStop(.5,ts+'.85)');gr.addColorStop(1,ts+'.6)');x.shadowColor=col;x.shadowBlur=fp*.28;x.fillStyle=gr;x.fillText(sp,512,Y);x.shadowBlur=0;x.lineWidth=Math.max(2,fp*.012);x.strokeStyle='rgba(255,255,255,.18)';x.strokeText(sp,512,Y);
  var s=new T.Sprite(new T.SpriteMaterial({map:new T.CanvasTexture(c),transparent:true,depthWrite:false,depthTest:false,opacity:.92}));s.renderOrder=10;s.scale.set(R0*1.8,SQ?R0*1.8:R0*.45,1);return s})();
 g.add(tag);S.add(g);if(opt.orb===false)g.visible=false;
 /* Starlight headliner: true black, pin-sharp white and violet stars, each twinkling on its own clock. No galaxy, no haze. */
 var SN=opt.stars||520,starU={uT:{value:0},uP:{value:Math.min(2,window.devicePixelRatio||1)}},stars=(function(){var g=new T.BufferGeometry(),p=new Float32Array(SN*3),a=new Float32Array(SN*4),c=new Float32Array(SN*3),q=new T.Color(),W=['#ffffff','#ffffff','#f3f0ff','#cdbbff','#ab8bff','#8f68ff','#a985ff'];
  for(var i=0;i<SN;i++){var m=Math.random(),hero=m>.982,big=m>.95,mid=m>.8;p[i*3]=Math.random()*2-1;p[i*3+1]=Math.random()*2-1;a[i*4]=hero?5.2+Math.random()*2.2:big?3+Math.random()*.9:mid?1.45+Math.random()*.45:.9+Math.random()*.5;a[i*4+1]=Math.random()*6.283;a[i*4+2]=.5+Math.random()*1.9;a[i*4+3]=big?1:mid?1:.5+Math.random()*.4;q.set(W[Math.floor(Math.random()*W.length)]);c[i*3]=q.r;c[i*3+1]=q.g;c[i*3+2]=q.b}
  g.setAttribute('position',new T.BufferAttribute(p,3));g.setAttribute('a',new T.BufferAttribute(a,4));g.setAttribute('color',new T.BufferAttribute(c,3));
  var pts=new T.Points(g,new T.ShaderMaterial({uniforms:starU,transparent:true,depthWrite:false,depthTest:false,blending:add,vertexShader:'attribute vec4 a;attribute vec3 color;uniform float uT,uP;varying vec3 vC;varying float vO,vB;void main(){vC=color;float fl=.008+.0042*a.x;vec2 q=position.xy*1.08;q.x=mod(q.x+1.08+uT*fl,2.16)-1.08;q.y+=sin(uT*.11+a.y+q.x*1.6)*.012*min(a.x,3.);float w=.5+.5*sin(uT*a.z+a.y);float s=.5+.5*sin(uT*a.z*2.7+a.y*3.1);float f=pow(.5+.5*sin(uT*a.z*1.7+a.y*5.3),14.);vO=a.w*(.1+.6*w*w*(.55+.45*s)+.9*f);vB=step(2.9,a.x);gl_PointSize=a.x*uP*(vB>.5?3.4:1.25);gl_Position=vec4(q,.999,1.);}',
   fragmentShader:'varying vec3 vC;varying float vO,vB;void main(){vec2 p=gl_PointCoord-.5;float d=length(p)*2.;float o;if(vB>.5){float v=min(vO,1.);float core=1.-smoothstep(.04+.11*v,.09+.16*v,d);float rays=(1.-smoothstep(0.,.035,abs(p.x)))*pow(1.-smoothstep(.0,.5,abs(p.y)),1.6)+(1.-smoothstep(0.,.035,abs(p.y)))*pow(1.-smoothstep(.0,.5,abs(p.x)),1.6);o=core+rays*.85*vO;}else o=(1.-smoothstep(.25+.35*min(vO,1.),.55+.45*min(vO,1.),d));if(o<.01)discard;gl_FragColor=vec4(mix(vC,vec3(1.),vB*.35),min(o,1.)*min(vO,1.));}'}));pts.frustumCulled=false;pts.renderOrder=-10;return pts})();if(!opt.bare)S.add(stars);
 var ext=-1,es=0,dk=0,docked=false,hk=0,gone=false,tk2=0,tiny=false,fk=0,focus=false,_v=new T.Vector3(),mode='home',k=0,t=0,tk=opt.talking?1:0,talking=!!opt.talking,last=performance.now(),dead=false;
 function hh(){return 60*Math.tan(25*Math.PI/180)}
 function frame(now){if(dead)return;var dt=Math.min(.1,(now-last)/1000);last=now;t+=dt;
  k+=((mode==='top'?1:0)-k)*Math.min(1,dt*4);dk+=((docked?1:0)-dk)*Math.min(1,dt*7);hk+=((gone?1:0)-hk)*Math.min(1,dt*7);tk2+=((tiny?1:0)-tk2)*Math.min(1,dt*6);fk+=((focus?1:0)-fk)*Math.min(1,dt*5);
  var H=hh(),topY=H-H*(2*(opt.topPx||96)/(cv.clientHeight||844));
  var cw=cv.clientWidth||390,ch=cv.clientHeight||844,hw=H*cw/ch,dxc=(opt.dockX!=null?opt.dockX:cw/2)*(1-tk2)+36*tk2,dyc=(opt.dockY||112)*(1-tk2)+62*tk2,dx=-hw+2*hw*(dxc/cw),dy=H-2*H*(dyc/ch);var oy=-2*H*((opt.offsetY||0)/ch);g.position.set(dx*dk,(topY*k+oy)*(1-dk)+dy*dk+Math.sin(t*.7)*.5*(1-dk*.6),0);var iw=opt.intro?Math.min(1,t/1.8):1,ie=opt.intro?.06+.94*(1-Math.pow(1-iw,3)):1;var sc=(1-.56*k)*(opt.big||1)*(1+.015*Math.sin(t*1.3))*ie;g.scale.setScalar(Math.max(.0001,(sc*(1-dk)+((opt.dockScale||.56)*(1-tk2)+.2*tk2)*(1+.02*Math.sin(t*1.6))*dk)*(1-hk)));if(fk>.001){var fy=H-2*H*((ch*.33)/ch),fs=.95*(1+.02*Math.sin(t*1.6));g.position.set(g.position.x*(1-fk),g.position.y*(1-fk)+fy*fk,0);g.scale.setScalar(g.scale.x*(1-fk)+fs*fk)}g.visible=opt.orb!==false&&hk<.99;g.rotation.y=t*.09;g.rotation.z=Math.sin(t*.4)*.06;
  u.uT.value=t*1.25;if(ext>=0)es+=(ext-es)*Math.min(1,dt*10);var lv=(ext>=0?.3+.7*es:.45+.18*Math.sin(t*2))+.35*tk;u.uI.value=lv;
  rs.forEach(function(ln){var q=ln.userData,p=ln.geometry.attributes.position.array,n=p.length/3;
   for(var s=0;s<n;s++){var a=s/n*6.2832,w=Math.sin(a*q.f+t*q.sp+q.ph)*.55+Math.sin(a*(q.f+2)-t*q.sp*1.3+q.ph*2)*.35+Math.sin(a*(q.f+5)+t*2.2)*.15*lv,r=R0*(.95+w*(.05+.16*lv));p[s*3]=Math.cos(a)*r;p[s*3+1]=Math.sin(a)*r;p[s*3+2]=0}
   ln.geometry.attributes.position.needsUpdate=true;ln.rotateOnAxis(q.ax,q.rot*.016)});
  tk+=((talking?1:0)-tk)*Math.min(1,dt*3);for(var oi=0;oi<3;oi++){orbits[oi].ph+=dt*orbits[oi].sp*(1+lv*.6)*(oi===0?1:tk*1.8)}var ep=el.geometry.attributes.position.array;for(var i=0;i<EN;i++){var ob=orbits[i%3],a=(i/EN)*6.2832*3+ob.ph;_v.set(Math.cos(a)*ob.r,Math.sin(a)*ob.r,0).applyQuaternion(ob.q);ep[i*3]=_v.x;ep[i*3+1]=_v.y;ep[i*3+2]=_v.z}
  el.geometry.attributes.position.needsUpdate=true;halo.material.opacity=(opt.bare?.25:.1)+.2*lv;
  starU.uT.value=t;
  C.position.x=Math.sin(t*.05)*3;C.lookAt(0,0,0);
  R.render(S,C);requestAnimationFrame(frame)}
 requestAnimationFrame(frame);
 return {setFocus:function(b){focus=!!b},setTiny:function(b){tiny=!!b},setGone:function(b){gone=!!b},setDock:function(b,y,sc){docked=!!b;if(y!=null)opt.dockY=y;if(sc!=null)opt.dockScale=sc},setLevel:function(v){ext=Math.max(0,Math.min(1,+v||0))},setTalking:function(b){talking=!!b},setMode:function(m){mode=m},destroy:function(){dead=true;try{R.dispose()}catch(e){}}};
}
window.HelixOrb={mount:mount};
})();
