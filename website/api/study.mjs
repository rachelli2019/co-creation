import {handle} from '../server/http.mjs';
export const config={maxDuration:300};
export default (req,res)=>handle(req,res,{path:'/api/study'});
