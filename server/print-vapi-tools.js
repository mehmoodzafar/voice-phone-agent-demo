// npm run vapi-tools : prints the tool definitions to create at Vapi.
import { vapiTools } from './vapi.js';

console.log(JSON.stringify(vapiTools({ publicUrl: (process.env.PUBLIC_URL ?? 'https://YOUR-SERVER').replace(/\/+$/, ''), credentialId: process.env.VAPI_CREDENTIAL_ID }), null, 2));
