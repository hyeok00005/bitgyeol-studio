export class PlanEditor {
  constructor(canvas, onChange, onStatus) {
    this.canvas=canvas;this.ctx=canvas.getContext('2d');this.onChange=onChange;this.onStatus=onStatus;
    this.tool='select';this.selected=null;this.first=null;this.history=[];this.plan=null;this.image=null;
    canvas.onpointerdown=e=>{e.preventDefault();const r=canvas.getBoundingClientRect();this.point({x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height})};
  }
  setPlan(plan, reset=true) {this.plan=plan;if(reset){this.history=[];this.selected=null;this.first=null}this.image=new Image();this.image.onload=()=>this.draw();this.image.src=plan.image;this.draw()}
  setTool(tool){this.tool=tool;this.first=null;this.onStatus({tool,selected:this.selected});this.draw()}
  snapshot(){this.history.push(JSON.stringify({walls:this.plan.walls,crop:this.plan.crop,lamps:this.plan.lamps}));if(this.history.length>30)this.history.shift()}
  changed(){this.draw();this.onChange(this.plan);this.onStatus({tool:this.tool,selected:this.selected})}
  undo(){if(!this.history.length)return;Object.assign(this.plan,JSON.parse(this.history.pop()));this.selected=null;this.changed()}
  remove(){if(this.selected==null)return;this.snapshot();this.plan.walls=this.plan.walls.filter(w=>w.id!==this.selected);this.selected=null;this.changed()}
  convert(kind){const wall=this.plan.walls.find(w=>w.id===this.selected);if(!wall)return;this.snapshot();wall.kind=kind;this.changed()}
  point(p){if(!this.plan)return;p.x=Math.max(0,Math.min(1,p.x));p.y=Math.max(0,Math.min(1,p.y));
    if(this.tool==='select'){let best=null,dist=Infinity;for(const w of this.plan.walls){let d=distance(p,w);if(d<dist){best=w.id;dist=d}}this.selected=dist<.025?best:null;this.draw();this.onStatus({tool:this.tool,selected:this.selected});return}
    if(this.tool==='lamp'){this.snapshot();this.plan.lamps??=[];this.plan.lamps.push({u:p.x,v:p.y});this.changed();return}
    if(!this.first){this.first=p;this.draw();this.onStatus({tool:this.tool,selected:this.selected,first:true});return}
    const a=this.first;this.first=null;if(Math.hypot(a.x-p.x,a.y-p.y)<.015){this.draw();return}this.snapshot();
    if(this.tool==='crop'){this.plan.crop=[Math.min(a.x,p.x),Math.min(a.y,p.y),Math.max(a.x,p.x),Math.max(a.y,p.y)];this.tool='select'}
    else{let id=Math.max(0,...this.plan.walls.map(w=>w.id))+1;this.plan.walls.push({id,x1:a.x,y1:a.y,x2:p.x,y2:p.y,kind:'wall',origin:'manual'});this.selected=id}
    this.changed();
  }
  draw(){const {canvas:c,ctx:g,plan:p}=this;if(!p){g.clearRect(0,0,c.width,c.height);return}c.width=p.width;c.height=p.height;g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);if(this.image?.complete)g.drawImage(this.image,0,0,c.width,c.height);
    const [x,y,xx,yy]=p.crop;g.fillStyle='#173d5240';g.fillRect(0,0,c.width,y*c.height);g.fillRect(0,yy*c.height,c.width,(1-yy)*c.height);g.fillRect(0,y*c.height,x*c.width,(yy-y)*c.height);g.fillRect(xx*c.width,y*c.height,(1-xx)*c.width,(yy-y)*c.height);g.strokeStyle='#da9636';g.lineWidth=3;g.strokeRect(x*c.width,y*c.height,(xx-x)*c.width,(yy-y)*c.height);
    for(const w of p.walls){g.strokeStyle=w.id===this.selected?'#ef9139':w.kind==='window'?'#1797c3':'#267e68';g.lineWidth=w.id===this.selected?6:3;g.beginPath();g.moveTo(w.x1*c.width,w.y1*c.height);g.lineTo(w.x2*c.width,w.y2*c.height);g.stroke()}
    for(const l of p.lamps||[]){g.fillStyle='#f4be41';g.strokeStyle='#6d5927';g.beginPath();g.arc(l.u*c.width,l.v*c.height,8,0,Math.PI*2);g.fill();g.stroke()}
    if(this.first){g.fillStyle='#ef9139';g.beginPath();g.arc(this.first.x*c.width,this.first.y*c.height,7,0,Math.PI*2);g.fill()}
  }
}
function distance(p,w){let dx=w.x2-w.x1,dy=w.y2-w.y1,t=Math.max(0,Math.min(1,((p.x-w.x1)*dx+(p.y-w.y1)*dy)/(dx*dx+dy*dy)));return Math.hypot(p.x-w.x1-t*dx,p.y-w.y1-t*dy)}
