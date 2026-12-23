/** A single match per line. Keep the hit in view even in a minified file,
 * retaining only enough context to match across decoded chunks. Results
 * remain private to one file until the reader validates the complete file. */
export function lineMatches(query:string, capacity:number) {
  const width=Math.max(600,query.length);
  const hits:{line:number;text:string}[]=[];
  let line=1, carry='', clipped=false, captured=false;
  function consume(chunk:string) {
    for(let start=0; start<chunk.length && hits.length<capacity;) {
      const end=chunk.indexOf('\n',start);
      if(!captured) {
        const text=carry+chunk.slice(start,end<0?undefined:end);
        const index=text.indexOf(query);
        if(index<0) {
          if(end<0) {
            const keep=width+query.length;
            clipped ||= text.length>keep;
            carry=text.slice(-keep);
          }
        } else {
          // A short final line can use the space after the match for leading context.
          const context=Math.floor((width-query.length)/2);
          let from=Math.max(0,Math.min(index-context,text.length-width));
          if(from && /[\uDC00-\uDFFF]/u.test(text[from])) from--;
          const rest=text.slice(from);
          if(end<0 && rest.length<=width) {
            carry=rest;
            clipped ||= from>0;
          } else {
            const last=width+(/[\uDC00-\uDFFF]/u.test(rest[width]??'')?1:0);
            hits.push({line,text:(clipped||from?'…':'')+rest.slice(0,last)+(rest.length>last?'…':'')});
            captured=true;
          }
        }
      }
      if(end<0)break;
      start=end+1;
      line++;
      carry='';
      clipped=captured=false;
    }
  }
  return {consume,finish:()=>{consume('\n');return hits;}};
}
