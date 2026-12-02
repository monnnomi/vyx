import {createStandaloneServer} from '../server/standalone.js';
const port=Number(process.env.PORT||4173);
process.env.PUBLIC_APP_URL=`http://127.0.0.1:${port}`;
createStandaloneServer().listen(port,'127.0.0.1',()=>console.log(`VYX AI development: http://127.0.0.1:${port}`));
