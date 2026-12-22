((root,factory)=>{
  const result=factory();
  if(typeof module==='object'&&module.exports)module.exports=result;
  else root.azReceiptImage=result;
})(globalThis,()=>{
  'use strict';
  const modes=['original','enhanced','grayscale','blackwhite'];
  const fullQuad=[[0,0],[10000,0],[10000,10000],[0,10000]];
  const clamp=(value,minimum,maximum)=>Math.max(minimum,Math.min(maximum,value));
  const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  function validQuad(value){
    if(!Array.isArray(value)||value.length!==4||value.some(point=>!Array.isArray(point)||point.length!==2||point.some(v=>!Number.isInteger(v)||v<0||v>10000)))return false;
    let area=0;
    for(let i=0;i<4;i++){
      const a=value[i],b=value[(i+1)%4],c=value[(i+2)%4];
      if((b[0]-a[0])*(c[1]-b[1])-(b[1]-a[1])*(c[0]-b[0])<=10000)return false;
      area+=a[0]*b[1]-a[1]*b[0];
    }
    return area>6_000_000;
  }
  function settings(value){
    if(!value||typeof value!=='object'||!modes.includes(value.mode)||![0,90,180,270].includes(value.rotation)||value.quad!==null&&!validQuad(value.quad))throw Error('Invalid receipt image settings.');
    return {mode:value.mode,rotation:value.rotation,quad:value.quad};
  }
  function detect(luma,width,height,crop){
    if(!crop||crop.width>=9800&&crop.height>=9800)return null;
    const left=Math.floor(width*crop.left/10000),top=Math.floor(height*crop.top/10000);
    const right=Math.min(width-1,Math.ceil(width*(crop.left+crop.width)/10000)),bottom=Math.min(height-1,Math.ceil(height*(crop.top+crop.height)/10000));
    const center=[],edge=[];
    for(let y=0;y<height;y+=2)for(let x=0;x<width;x+=2){
      const sample=luma[y*width+x];
      if(x>left+(right-left)*.25&&x<right-(right-left)*.25&&y>top+(bottom-top)*.25&&y<bottom-(bottom-top)*.25)center.push(sample);
      else if(x<left||x>right||y<top||y>bottom)edge.push(sample);
    }
    if(!center.length||!edge.length)return null;
    const median=values=>values.sort((a,b)=>a-b)[Math.floor(values.length*.65)];
    const paper=median(center),background=median(edge);
    if(paper<135||paper-background<35)return null;
    const threshold=background+(paper-background)*.6;
    const corners=[null,null,null,null],scores=[Infinity,-Infinity,-Infinity,Infinity];
    for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++){
      if(luma[y*width+x]<threshold)continue;
      const score=[x+y,x-y,x+y,x-y];
      for(let i=0;i<4;i++){
        const better=i===0||i===3?score[i]<scores[i]:score[i]>scores[i];
        if(better){scores[i]=score[i];corners[i]=[Math.round(10000*x/(width-1)),Math.round(10000*y/(height-1))];}
      }
    }
    return validQuad(corners)?corners:null;
  }
  // Map a rectangle to the reviewed source quadrilateral by projective interpolation.
  function rectify(input,width,height,quad){
    if(!validQuad(quad))throw Error('Select four corners clockwise, starting at top-left.');
    const points=quad.map(([x,y])=>[x*(width-1)/10000,y*(height-1)/10000]);
    const [p0,p1,p2,p3]=points;
    const outputWidth=Math.max(1,Math.round(Math.max(distance(p0,p1),distance(p3,p2))));
    const outputHeight=Math.max(1,Math.round(Math.max(distance(p0,p3),distance(p1,p2))));
    const scale=Math.min(1,2200/Math.max(outputWidth,outputHeight));
    const w=Math.max(1,Math.round(outputWidth*scale)),h=Math.max(1,Math.round(outputHeight*scale));
    const dx1=p1[0]-p2[0],dx2=p3[0]-p2[0],dx3=p0[0]-p1[0]+p2[0]-p3[0];
    const dy1=p1[1]-p2[1],dy2=p3[1]-p2[1],dy3=p0[1]-p1[1]+p2[1]-p3[1];
    const denominator=dx1*dy2-dx2*dy1;
    if(Math.abs(denominator)<1e-6)throw Error('The selected corners are too narrow.');
    const g=(dx3*dy2-dx2*dy3)/denominator,hh=(dx1*dy3-dx3*dy1)/denominator;
    const a=p1[0]-p0[0]+g*p1[0],b=p3[0]-p0[0]+hh*p3[0];
    const d=p1[1]-p0[1]+g*p1[1],e=p3[1]-p0[1]+hh*p3[1];
    const output=new Uint8ClampedArray(w*h*4);
    for(let y=0;y<h;y++){
      const v=y/Math.max(h-1,1);
      for(let x=0;x<w;x++){
        const u=x/Math.max(w-1,1),z=g*u+hh*v+1;
        const sx=clamp((a*u+b*v+p0[0])/z,0,width-1),sy=clamp((d*u+e*v+p0[1])/z,0,height-1);
        const x0=Math.floor(sx),y0=Math.floor(sy),x1=Math.min(width-1,x0+1),y1=Math.min(height-1,y0+1);
        const fx=sx-x0,fy=sy-y0,at=(cx,cy,c)=>(cy*width+cx)*4+c;
        const to=(y*w+x)*4;
        for(let c=0;c<3;c++)output[to+c]=input[at(x0,y0,c)]*(1-fx)*(1-fy)+input[at(x1,y0,c)]*fx*(1-fy)+input[at(x0,y1,c)]*(1-fx)*fy+input[at(x1,y1,c)]*fx*fy;
        output[to+3]=255;
      }
    }
    return {data:output,width:w,height:h};
  }
  function enhance(input,width,height,mode){
    if(mode==='original')return input;
    const out=new Uint8ClampedArray(input),luma=new Uint8Array(width*height);
    for(let index=0;index<luma.length;index++)luma[index]=Math.round(.299*input[index*4]+.587*input[index*4+1]+.114*input[index*4+2]);
    if(mode==='grayscale'){
      for(let i=0;i<luma.length;i++)out.fill(luma[i],i*4,i*4+3);
      return out;
    }
    const stride=width+1,integral=new Float64Array(stride*(height+1));
    for(let y=1;y<=height;y++){
      let sum=0;
      for(let x=1;x<=width;x++){sum+=luma[(y-1)*width+x-1];integral[y*stride+x]=integral[(y-1)*stride+x]+sum;}
    }
    const radius=Math.max(8,Math.round(Math.min(width,height)/35));
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const x0=Math.max(0,x-radius),x1=Math.min(width,x+radius+1),y0=Math.max(0,y-radius),y1=Math.min(height,y+radius+1);
      const mean=(integral[y1*stride+x1]-integral[y0*stride+x1]-integral[y1*stride+x0]+integral[y0*stride+x0])/((x1-x0)*(y1-y0));
      const i=y*width+x,n=luma[i];
      if(mode==='blackwhite'){out.fill(n<mean-13?0:255,i*4,i*4+3);continue;}
      const adjusted=clamp(200+(n-mean)*1.65,0,255);
      const neighbors=(luma[y*width+Math.max(0,x-1)]+luma[y*width+Math.min(width-1,x+1)]+luma[Math.max(0,y-1)*width+x]+luma[Math.min(height-1,y+1)*width+x])/4;
      const change=adjusted-n+(n-neighbors)*.3;
      for(let c=0;c<3;c++)out[i*4+c]=clamp(input[i*4+c]+change,0,255);
    }
    return out;
  }
  return {modes,fullQuad,validQuad,settings,detect,rectify,enhance};
});
