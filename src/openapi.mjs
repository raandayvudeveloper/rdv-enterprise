import {randomUUID} from 'node:crypto';
import {hasRole} from './domain.mjs';

function op(summary,tag,responses={200:{description:'OK'},401:{description:'Unauthenticated'},403:{description:'Forbidden'},409:{description:'Conflict'}}){
 return {summary,tags:[tag],responses};
}

export function buildOpenApiSpec(){
 const paths={
  '/api/config':{get:op('Active server mode (demo or firebase-emulator)','Core')},
  '/api/login':{post:op('Authenticate demo/emulator account and issue HttpOnly session cookie','Core')},
  '/api/logout':{post:op('Revoke active session cookie','Core')},
  '/api/sessions/revoke-all':{post:op('Revoke all active sessions for signed-in account','Core')},
  '/api/me':{get:op('Resolved user identity, role grants, branch scope, MFA timestamp & allowed modules','Core')},
  '/api/auth/step-up/request':{post:op('Issue 6-digit privileged local MFA step-up challenge','Core')},
  '/api/auth/step-up/verify':{post:op('Verify privileged MFA challenge and stamp session mfaVerifiedAt','Core')},
  '/api/entities':{get:op('List registered legal entities','Core')},
  '/api/branches':{get:op('List role-scoped stores and effective royalty rates','Brand')},
  '/api/accounts/{id}/grants':{post:op('Replace role grants & expiry on target account','Core')},
  '/api/approvals/{id}/approve':{post:op('Two-person superadmin approval decision','Core')},
  '/api/audit/export':{get:op('Redacted append-only audit trail CSV export','Core')},
  '/api/royalties':{get:op('List historical royalty versions','Brand'),post:op('Append draft local royalty rate version','Brand')},
  '/api/royalty-statements':{get:op('Compute whole-centavo branch royalty statement for YYYY-MM','Brand')},
  '/api/brand/royalty-requests':{get:op('List maker-checker royalty change requests','Brand'),post:op('Submit maker-checker royalty request with exempt-branch guard','Brand')},
  '/api/brand/royalty-requests/{id}/approve':{post:op('Second-superadmin approval activating effective-dated royalty versions','Brand')},
  '/api/brand/branches/{id}/beneficiary':{post:op('Confirm branch royalty recipients and collection mode (central-agent/direct)','Brand')},
  '/api/brand/settlements/generate':{post:op('Idempotently generate monthly royalty settlements','Brand')},
  '/api/brand/settlements/{id}/bill':{post:op('Post balanced GL royalty billing entries separating agent liability','Brand')},
  '/api/catalog':{get:op('Role-scoped catalog items, BOMs, prices and branches','Catalog')},
  '/api/items':{post:op('Create finished/ingredient/packaging item (made-to-order or preproduced)','Catalog')},
  '/api/sales':{get:op('Branch-scoped POS receipts','POS'),post:op('Post idempotent sale, stock deduction, KDS ticket, GL journal & outbox events','POS')},
  '/api/orders':{get:op('List branch open/paid/voided orders','POS'),post:op('Hold or create open POS ticket without deducting stock','POS')},
  '/api/orders/{id}/pay':{post:op('Settle open or mobile pickup order with single or split tender','POS')},
  '/api/tickets/metrics':{get:op('Zero-PII customer order status board and KDS prep metrics','POS')},
  '/api/pos/offline-snapshot':{get:op('Issue HMAC-signed branch catalog snapshot for offline POS cache','POS')},
  '/api/pos/offline-sync':{post:op('Idempotent chronological replay of offline cash sales','POS')},
  '/api/pos/offline-logs':{get:op('List synced offline POS tablet operational logs by branch','POS'),post:op('Idempotent sync of offline POS tablet operational logs','POS')},
  '/api/shifts/open':{post:op('Open branch cash drawer shift with opening float','POS')},
  '/api/cafe/gm-comparison':{get:op('GM and Superadmin multi-store ranked performance comparison','Cafe')},
  '/api/cafe/tables':{get:op('List branch floor tables','Cafe'),post:op('Update branch table occupancy status','Cafe')},
  '/api/cafe/waitlist':{get:op('List zero-PII guest waitlist','Cafe'),post:op('Add waitlist entry','Cafe')},
  '/api/cafe/checklists':{get:op('List branch opening/food-safety/closing checklists','Cafe'),post:op('Submit completed branch checklist','Cafe')},
  '/api/cafe/menu-engineering':{get:op('Recipe costing, margin quadrants and 7-day ingredient demand forecast','Cafe')},
  '/api/commissary/replenishment-preview':{get:op('Whole-unit replenishment suggestion preview','Commissary')},
  '/api/commissary/batches':{get:op('List preproduction batches','Commissary'),post:op('Complete idempotent preproduction batch consuming BOM once','Commissary')},
  '/api/supply-orders':{post:op('Release central supply order and emit replenishment outbox event','Commissary')},
  '/api/dispatches':{post:op('Assign vehicle/route dispatch for supply order','Logistics')},
  '/api/dispatches/{id}/confirm-receipt':{post:op('Branch receipt confirmation with partial delivery dispute & billing doc','Logistics')},
  '/api/finance/trial-balance':{get:op('Entity trial balance in whole centavos','Finance')},
  '/api/finance/consolidation':{get:op('Controlled-entity consolidation with intercompany & dividend eliminations','Finance')},
  '/api/finance/budgets':{get:op('Entity budget vs actual GL variance','Finance'),post:op('Set entity monthly account budget','Finance')},
  '/api/finance/bank-reconciliation/lines':{post:op('Add bank statement line for period reconciliation','Finance')},
  '/api/finance/forecast':{get:op('Indicative 30/60/90-day entity cash flow forecast','Finance')},
  '/api/finance/assets':{get:op('List entity fixed assets','Finance'),post:op('Register fixed asset for straight-line depreciation','Finance')},
  '/api/finance/assets/{id}/depreciate':{post:op('Post monthly Dr 6100 / Cr 1500 depreciation journal','Finance')},
  '/api/finance/recurring/{id}/run':{post:op('Idempotently generate monthly submitted expense from template','Finance')},
  '/api/hr/jobs':{get:op('List job requisitions','HR'),post:op('Create job requisition','HR')},
  '/api/hr/applicants/{id}/hire':{post:op('Atomically onboard offer-stage applicant into active employee directory','HR')},
  '/api/hr/analytics':{get:op('Integer workforce headcount, funnel & KPI analytics','HR')},
  '/api/people/me':{get:op('Self-only employee portal dashboard, schedules, KPIs & payslips','People')},
  '/api/realestate/overview':{get:op('Property portfolio, CAPEX vs OPEX, leases, rent & permits','Real Estate')},
  '/api/holdings/overview':{get:op('Corporate ownership, shareholders, capital allocation & dividends','Holdings')},
  '/api/capital/overview':{get:op('Investor registry, dual verification, report snapshots & bulletins','Capital')},
  '/api/investor/overview':{get:op('Self-only personal investor holdings, published reports & inbox','Investor')},
  '/api/customer-intelligence/dashboard':{get:op('Marketing & Superadmin-only CRM segments, campaigns & support queue','Customer Intelligence')},
  '/api/customer-intelligence/support/{id}/resolve':{post:op('Resolve customer inquiry and send portal notification','Customer Intelligence')},
  '/api/rewards/menu':{get:op('Published retail menu items for mobile pickup ordering','Rewards')},
  '/api/rewards/orders':{get:op('Customer own pickup orders and KDS status','Rewards'),post:op('Place takeaway pickup order into Cafe Open Tickets','Rewards')},
  '/api/rewards/support':{get:op('Customer own support tickets','Rewards'),post:op('Submit customer support inquiry','Rewards')},
  '/api/compliance/tax-profiles':{post:op('Draft entity tax profile with BIR signoff reference','Compliance')},
  '/api/ops/outbox':{get:op('Superadmin outbox event queue and counts','Operations')},
  '/api/ops/outbox/process':{post:op('Process pending outbox events with consumer deduplication','Operations')},
  '/api/ops/outbox/{id}/retry':{post:op('Requeue dead-letter outbox event for processing','Operations')},
  '/api/ops/outbox/{id}/reconcile':{post:op('Manually reconcile dead-letter outbox event','Operations')},
  '/api/attachments':{get:op('List scope-authorized private attachment metadata','Operations'),post:op('Upload magic-byte & SHA-256 verified private attachment','Operations')},
  '/api/attachments/{id}/content':{get:op('Fetch scope-checked private attachment binary & audit access','Operations')},
  '/api/ops/openapi':{get:op('Download OpenAPI 3.1 contract JSON specification','Operations')},
  '/api/ops/readiness':{get:op('Live system readiness diagnostics and 6 pre-production human signoff gates','Operations')},
  '/api/ops/signoffs/{gateId}/submit':{post:op('Submit human signoff evidence for a pre-production gate','Operations')},
  '/api/ops/signoffs/{gateId}/verify':{post:op('Second-superadmin maker-checker verification of signoff gate','Operations')}
 };
 return {
  openapi:'3.1.0',
  info:{
   title:'RAAN DAY VU (RDV) Enterprise Management System API',
   version:'1.0.0-local-rc',
   description:'Local Development & Firebase Emulator API Contract (whole-centavo integer accounting, integer stock units, basis-point rates, deny-by-default RBAC).'
  },
  servers:[{url:'http://localhost:3000',description:'Local development loopback server'}],
  components:{
   securitySchemes:{
    sessionCookie:{type:'apiKey',in:'cookie',name:'rdv_session'}
   },
   schemas:{
    MoneyCentavos:{type:'integer',description:'Philippine Peso amount in integer minor units (centavos = PHP * 100)'},
    BasisPoints:{type:'integer',minimum:0,maximum:10000,description:'Rate/weight in integer basis points (100 bps = 1%)'},
    OutboxEvent:{
     type:'object',
     properties:{
      id:{type:'string'},
      eventType:{type:'string'},
      aggregateId:{type:'string'},
      version:{type:'integer'},
      status:{type:'string',enum:['pending','processed','dead-letter','reconciled']},
      attempts:{type:'integer'},
      correlationId:{type:'string'},
      createdAt:{type:'string',format:'date-time'}
     }
    }
   }
  },
  security:[{sessionCookie:[]}],
  paths
 };
}

export function openapiRoutes({store,json,denied}){
 return async function handle(req,res,path,user){
  if(path==='/api/ops/openapi'&&req.method==='GET'){
   if(!hasRole(user,'superadmin')){
    await denied(user,req,path);
    json(res,403,{error:'Superadmin access required for OpenAPI contract'});
    return true;
   }
   await store.append([['audit',{id:randomUUID(),action:'ops.openapi.read',actor:user.id,createdAt:new Date().toISOString(),details:{specVersion:'3.1.0'}}]]);
   json(res,200,buildOpenApiSpec());
   return true;
  }
  return false;
 };
}
