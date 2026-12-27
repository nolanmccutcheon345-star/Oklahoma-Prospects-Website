import test from "node:test";
import assert from "node:assert/strict";
import {readFile,readdir} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {randomUUID} from "node:crypto";
import type {Sql} from "./db";
import {emptyDevelopment} from "./pd/empty";
import {seedDevelopment} from "./pd/seed";
import { sampleClub } from "./teams/seed";
test('identical athlete retries succeed; changed details cannot reuse a request',async()=>{
  const db = new PGlite();
  const wrap = (query: PGlite["query"]): Sql => {
    const sql = (async (parts: TemplateStringsArray, ...values: unknown[]) =>
      (
        await query(
          parts.reduce((s, p, i) => s + (i ? `$${i}` : "") + p, ""),
          values,
        )
      ).rows) as Sql;
    sql.query = (async (text: string, values: unknown[] = []) =>
      (await query(text, values)).rows) as Sql["query"];
    sql.transaction = (work) =>
      db.transaction((tx) => work(wrap(tx.query.bind(tx) as PGlite["query"])));
    return sql;
  };
  try {
    for (const name of (await readdir("migrations")).filter((n) => n.endsWith(".sql")).sort())
      await db.exec(await readFile("migrations/" + name, "utf8"));
    const sql = wrap(db.query.bind(db));




    for(const id of ['coach','parent']) {
      await sql`insert into "user"(id,email,name,"emailVerified","createdAt","updatedAt") values(${id},${id+'@example.invalid'},${id},true,now(),now())`;
      await sql`insert into profiles(user_id,email,name,role,family_id) values(${id},${id+'@example.invalid'},${id},${id},'family')`;
    }
    await sql`insert into club_athletes(id,user_id,household_email,name) values('athlete','parent','parent@example.invalid','Synthetic Athlete')`;
    await sql`update club_athletes set coach_ids='["coach-record"]'::jsonb where id='athlete'`;
    const full=emptyDevelopment();
    full.coaches=[{id:'coach-record',name:'Coach',email:'coach@example.invalid',active:true,specialties:[]}];
    full.families=[{id:'family',email:'parent@example.invalid',name:'Synthetic Household',parentName:'Parent',phone:'',athleteIds:['athlete'],leaderboardOptOut:true}];
    full.athletes=[{...seedDevelopment().athletes[0],id:'athlete',familyId:'family',firstName:'Synthetic',lastName:'Athlete',coachIds:['coach-record']}];
    await sql`insert into pd_working_file(id,payload,revision) values('club',${JSON.stringify(full)},7)`;
    const state=globalThis as typeof globalThis & {__pgSqlPromise__?:Promise<Sql>};
    const oldSql=state.__pgSqlPromise__,oldUrl=process.env.DATABASE_URL,oldContext=process.env.CONTEXT;
    try {
      process.env.DATABASE_URL='postgresql://unused.invalid/disposable';process.env.CONTEXT='dev';state.__pgSqlPromise__=Promise.resolve(sql);
      const {addAthlete, myWaivers}=await import('./portal.server');
      const { eventFamily } = await import("./training-events.server");
      // The synthetic team roster contains the same athlete and both guardian contacts,
      // but a legacy roster association alone is not billing-household authorization.
      const roster = sampleClub();
      roster._demo = false;
      const existing = roster.teams[0].roster[0];
      existing.id = "athlete";
      existing.name = "Synthetic Athlete";
      existing.familyId = "family";
      existing.parents = [
        {name:"Parent",rel:"parent",phone:"",email:"parent@example.invalid"},
        {name:"Other Parent",rel:"parent",phone:"",email:"existing-unlinked@example.invalid"},
      ];
      roster.teams[0].roster = [existing];
      await sql`insert into club_state(id,payload,rev,demo) values('oklahoma-prospects',${JSON.stringify(roster)}::jsonb,0,false)`;
      await sql`update club_athletes set birth_date='2014-06-01' where id='athlete'`;
      await sql`insert into club_waivers(id,user_id,athlete_id,version,signer_name,signed_at,consent_text) values('existing-waiver','parent','athlete','fixture','Parent',now()-interval '1 day','Test waiver')`;
      await sql`insert into "user"(id,email,name,"emailVerified","createdAt","updatedAt") values('existing-unlinked','existing-unlinked@example.invalid','Other Parent',true,now(),now())`;
      await sql`insert into profiles(user_id,email,name,role,family_id) values('existing-unlinked','existing-unlinked@example.invalid','Other Parent','parent','family')`;
      const recordsBefore = await sql`select id from club_athletes order by id`;
      assert.deepEqual((await eventFamily(sql, "parent")).players, [
        { id:"athlete", name:"Synthetic Athlete", birthDate:"2014-06-01" },
      ]);
      assert.deepEqual((await myWaivers("parent")).map(w=>[w.id,w.athlete_id]), [["existing-waiver","athlete"]]);
      assert.deepEqual((await eventFamily(sql, "existing-unlinked")).players, []);
      assert.deepEqual(await myWaivers("existing-unlinked"), []);
      assert.deepEqual(await sql`select id from club_athletes order by id`, recordsBefore);

      // Simulate an authorized Office guardian link in the disposable DB only.
      const [home] = await sql<{household_id:string}>`select household_id from club_athletes where id='athlete'`;
      await sql`insert into person_guardian_links(household_id,user_id) values(${home.household_id},'existing-unlinked')`;
      assert.deepEqual((await eventFamily(sql, "existing-unlinked")).players, [
        { id:"athlete", name:"Synthetic Athlete", birthDate:"2014-06-01" },
      ]);
      assert.deepEqual((await myWaivers("existing-unlinked")).map(w=>[w.id,w.athlete_id]), [["existing-waiver","athlete"]]);
      assert.deepEqual(await sql`select id from club_athletes order by id`, recordsBefore);
      const input={requestId:randomUUID(),name:'New Athlete',birthDate:'2018-01-01',sport:'baseball' as const,throws:'R' as const,bats:'R' as const};
      const first=await addAthlete('parent',input);
      assert.deepEqual(await addAthlete('parent',input),first);
      for(const change of [{name:'Different'},{birthDate:'2019-01-01'},{sport:'softball' as const},{throws:'L' as const},{bats:'L' as const}])
        await assert.rejects(addAthlete('parent',{...input,...change}),/already used/);
      assert.equal((await sql`select id from club_athletes where id=${first.id}`).length,1);
      assert.equal((await sql<{name:string}>`select name from club_athletes where id=${first.id}`)[0].name,'New Athlete');
      await assert.rejects(addAthlete('parent',{...input,requestId:'invalid'}));

      // A first-time camp parent has no roster association or pre-existing athlete.
      await sql`insert into "user"(id,email,name,"emailVerified","createdAt","updatedAt") values('camp-parent','camp-parent@example.invalid','Camp Parent',true,now(),now())`;
      await sql`insert into profiles(user_id,email,name,role) values('camp-parent','camp-parent@example.invalid','Camp Parent','parent')`;
      assert.deepEqual((await eventFamily(sql, "camp-parent")).players, []);
      const created = await addAthlete("camp-parent", { ...input, requestId: randomUUID() });
      assert.deepEqual((await eventFamily(sql, "camp-parent")).players, [
        { id: created.id, name: input.name, birthDate: input.birthDate },
      ]);
      assert.ok(!(await eventFamily(sql, "parent")).players.some((p) => p.id === created.id));
      const { campAgeError } = await import("./training-events-contracts");
      assert.equal(campAgeError({ sessions: [{ date: "2027-06-01", start: "09:00", end: "12:00" }], minAge: 6, maxAge: 13 }, input.birthDate), "");
      assert.ok(campAgeError({ sessions: [{ date: "2027-06-01", start: "09:00", end: "12:00" }], minAge: 6, maxAge: 13 }, "2024-01-01"));
    } finally {
      state.__pgSqlPromise__=oldSql;
      if(oldUrl===undefined)delete process.env.DATABASE_URL;else process.env.DATABASE_URL=oldUrl;
      if(oldContext===undefined)delete process.env.CONTEXT;else process.env.CONTEXT=oldContext;
    }
  } finally {await db.close();}
});
