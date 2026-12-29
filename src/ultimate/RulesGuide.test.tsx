import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { RulesGuide } from './RulesGuide'
import { photosEnabled } from './Collection'
import DuelDesk from './duel/DuelDesk'
import { PhotoMode, Player } from './Collectibles'

afterEach(()=>vi.unstubAllGlobals())

it('指南涵盖入门、培养、杯赛、巅峰、收藏、对决和选秀进化',()=>{
  const html=renderToStaticMarkup(<RulesGuide close={()=>{}}/>)
  for(const label of ['首赠 5 包','Lv.4（2600）','红卡特权','顶级 IGL','BO5 五局三胜','世界传奇全明星','0.15%','0.50%','暗物质黑卡','幻彩永恒','28 关传奇与炼狱试炼战役','转会市场','传奇兑换','15/18','18/22','96/96','公平房','掠夺选秀','绝境豪赌','永恒星辉','传奇进化实验室','化学反应共 14 套','荣誉陈列室'])expect(html).toContain(label)
  expect(html.match(/<section>/g)).toHaveLength(7)
})

it.each(['a.tcloudbaseapp.com','team.github.io'])('静态镜像 %s 直接引导至主站',hostname=>{
  vi.stubGlobal('location',{hostname})
  const html=renderToStaticMarkup(<DuelDesk exit={()=>{}}/>)
  expect(html).toContain('href="https://djmgr.cn/?legends"')
  expect(html).not.toContain('duel-create')
})

it('纯几何构建忽略旧实拍偏好，不渲染图片请求',()=>{
  vi.stubGlobal('localStorage',{getItem:()=> 'on'})
  vi.stubEnv('UT_PHOTOS',undefined)
  const html=renderToStaticMarkup(<PhotoMode.Provider value={photosEnabled()}><Player id="23东京Boaster"/></PhotoMode.Provider>)
  expect(html).toContain('data-original-art')
  expect(html).not.toContain('<img')
})
