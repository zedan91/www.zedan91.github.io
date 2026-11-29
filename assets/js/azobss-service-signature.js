export function setupServiceSignature(canvas,erase,whenErased=()=>{}){
  const pen=canvas.getContext('2d');
  let stroke=null,moved=false;
  function point(event){
    const bounds=canvas.getBoundingClientRect();
    return [(event.clientX-bounds.left)*canvas.width/bounds.width,(event.clientY-bounds.top)*canvas.height/bounds.height];
  }
  function start(event){
    if(stroke||event.button!==0)return;
    const [x,y]=point(event);
    stroke={id:event.pointerId,x,y};
    canvas.setPointerCapture(event.pointerId);
  }
  function trace(event){
    if(stroke?.id!==event.pointerId)return;
    const [x,y]=point(event);
    if(Math.hypot(x-stroke.x,y-stroke.y)<1)return;
    pen.beginPath();
    pen.moveTo(stroke.x,stroke.y);
    pen.lineTo(x,y);
    pen.stroke();
    stroke.x=x;stroke.y=y;
    moved=true;
  }
  function stop(event){if(stroke?.id===event.pointerId)stroke=null;}
  function clear(){
    stroke=null;
    moved=false;
    pen.clearRect(0,0,canvas.width,canvas.height);
  }
  pen.strokeStyle='#152238';
  pen.lineWidth=4;
  pen.lineCap='round';
  canvas.addEventListener('pointerdown',start);
  canvas.addEventListener('pointermove',trace);
  for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,stop);
  erase.addEventListener('click',()=>{clear();whenErased()});
  return {clear,value:()=>moved?canvas.toDataURL('image/png'):''};
}

