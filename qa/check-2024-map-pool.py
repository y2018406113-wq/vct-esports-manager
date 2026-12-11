import json
from playwright.sync_api import sync_playwright, expect
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/tmp/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in (1440,390):
        context=browser.new_context(viewport={'width':width,'height':900})
        page=context.new_page()
        errors=[]
        page.on('pageerror',lambda error:errors.append(str(error)))
        page.goto('http://127.0.0.1:18831/')
        page.get_by_role('button',name='我知道了').click()
        plan=page.evaluate("""async()=>{
          const {useCareerStore:s}=await import('/src/store/useCareerStore.ts');
          const {createInitialBPVetoState,autoCompleteBPVeto}=await import('/src/engine/BPEngine.ts');
          let seed=904;const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
          s.getState().startNewCareer('hist-2024:edg','hist-2024:seoul-browser-only');
          for(let i=0;i<10&&s.getState().phase!=='CHAMPIONS_SHANGHAI';i++)s.getState().simulateCurrentStage(rng);
          const st=s.getState(),match=st.championsShanghai.gslMatches.find(m=>m.teamAId&&m.teamBId);
          const maps=['abyss','ascent','bind','haven','icebox','lotus','sunset'];
          const teamA={...st.teams[match.teamAId],mapMastery:{...st.teams[match.teamAId].mapMastery}};
          const teamB={...st.teams[match.teamBId],mapMastery:{...st.teams[match.teamBId].mapMastery}};
          let picks;
          for(let i=0;i<200;i++){
            for(const map of maps){teamA.mapMastery[map]=60+Math.floor(rng()*35);teamB.mapMastery[map]=60+Math.floor(rng()*35)}
            picks=autoCompleteBPVeto(createInitialBPVetoState({bestOf:match.bestOf,teamA,teamB,mapPool:maps})).pickedMaps.map(x=>x.mapId);
            if(picks[0]==='icebox')break;
          }
          if(picks[0]!=='icebox')throw Error('No fixture generated for forced score-only map');
          s.setState({userTeamId:match.teamAId,teams:{...st.teams,[teamA.id]:teamA,[teamB.id]:teamB}});
          return {id:match.id,picks,maps};
        }""")
        page.get_by_test_id('nav-live-match-tab').click()
        expect(page.get_by_test_id('pre-match-bp-stage')).to_be_visible(timeout=15000)
        for m in plan['maps']:
            expect(page.get_by_test_id('bp-map-card-'+m)).to_have_count(1)
        expect(page.get_by_test_id('bp-map-card-summit')).to_have_count(0)
        expect(page.get_by_test_id('bp-map-card-corrode')).to_have_count(0)
        page.get_by_test_id('quick-auto-bp-btn').click()
        expect(page.get_by_role('heading',name='选图完成 · 比分模拟')).to_be_visible()
        page.get_by_role('button',name='重新选图').click()
        expect(page.get_by_test_id('pre-match-bp-stage')).to_be_visible()
        page.get_by_test_id('quick-auto-bp-btn').click()
        page.get_by_role('button',name='按选图模拟比分').click()
        actual=page.evaluate("""async id=>{const {useCareerStore:s}=await import('/src/store/useCareerStore.ts');
          const {championsShanghai:ch}=s.getState(); const m=[...ch.gslMatches,...ch.playoffMatches].find(x=>x.id===id); return {status:m.status,maps:m.mapResults.map(r=>r.mapId)};
        }""",plan['id'])
        assert actual['status']=='COMPLETED',actual
        assert actual['maps']==plan['picks'][:len(actual['maps'])],(actual,plan)
        assert not errors,errors
        print(json.dumps({'width':width,**actual}),flush=True)
        context.close()
    browser.close()

