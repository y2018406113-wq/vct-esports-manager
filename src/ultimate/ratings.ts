// Approved UT-only beta ratings. Five stats: aim, gameSense, clutch, utility, composure.
import type { PlayerAttributes } from '../types'

type ProfileRow = readonly [number, number, number, number, number, number, number]
const profiles:Record<string,ProfileRow>={
  "24首尔ZmjjKK": [99,95,96,88,99,84,80],
  "23东京ZmjjKK": [99,90,90,87,91,81,77],
  "24首尔Smoggy": [94,97,97,96,94,84,83],
  "25曼谷CHICHOO": [96,96,99,90,97,84,80],
  "24首尔nobody": [88,96,98,94,95,97,97],
  "24首尔CHICHOO": [94,95,94,90,96,82,80],
  "24首尔S1Mon": [86,94,93,99,94,84,80],
  "Life": [91,82,86,79,76,80,78],
  "FengF": [87,80,82,77,82,78,76],
  "Lysoar": [82,81,85,82,81,79,77],
  "Biank": [82,77,83,83,79,89,91],
  "whzy": [84,76,77,74,73,74,72],
  "Knight": [76,74,77,82,81,72,72],
  "heybay": [71,77,77,86,78,82,84],
  "yosemite": [76,73,75,75,67,72,72],
  "23洛杉矶Demon1": [99,95,96,88,97,80,77],
  "22伊斯坦布尔aspas": [98,92,89,86,95,80,77],
  "24马德里TenZ": [94,92,96,99,94,83,81],
  "23洛杉矶Boostio": [86,96,88,92,95,96,98],
  "23洛杉矶C0M": [86,94,99,92,94,87,86],
  "22雷克雅未克yay": [98,92,90,83,94,79,76],
  "23洛杉矶Jawgemo": [94,89,89,93,94,82,80],
  "23洛杉矶Ethan": [88,96,96,99,94,93,92],
  "zekken": [91,86,81,81,78,84,82],
  "s0m": [83,84,79,84,84,84,84],
  "Less": [89,88,84,77,78,86,84],
  "leaf": [84,76,77,73,74,74,72],
  "trent": [77,80,78,80,76,78,76],
  "bang": [77,80,73,72,73,78,76],
  "mada": [79,74,73,70,69,72,72],
  "23东京Derke": [98,89,96,86,94,80,77],
  "23东京Chronicle": [94,97,87,99,95,87,84],
  "23东京Boaster": [86,98,86,99,95,98,99],
  "23东京Alfajer": [97,97,96,87,99,81,79],
  "23东京Leo": [91,98,95,99,99,87,85],
  "cNed": [88,88,84,76,88,86,84],
  "nAts": [88,87,83,81,79,89,88],
  "Wo0t": [87,88,81,84,69,86,84],
  "ANGE1": [80,76,85,81,82,91,94],
  "Keiko": [83,80,80,71,71,78,76],
  "Boo": [72,81,79,87,83,91,92],
  "Shao": [75,79,76,79,81,77,75],
  "benjyfishy": [78,79,76,68,73,77,75],
  "Enzo": [73,73,80,80,75,88,90],
  "Magnum": [71,75,75,76,79,82,85],
  "24上海t3xture": [98,92,91,85,94,80,78],
  "24首尔Meteor": [97,92,92,86,94,81,78],
  "something": [96,94,89,82,89,87,85],
  "MaKo": [88,92,88,92,85,90,91],
  "f0rsakeN": [91,90,84,88,78,86,86],
  "Jinggg": [88,89,84,87,84,87,85],
  "Lakia": [78,85,85,88,89,83,81],
  "Karon": [85,90,82,91,81,87,85],
  "BuZz": [90,85,83,74,74,83,81],
  "d4v41": [77,83,76,84,76,86,84],
  "Zest": [77,77,82,80,75,75,73],
  "Dep": [82,75,77,70,70,73,72],
  "SugarZ3ro": [75,77,76,81,73,75,73],
  "Laz": [76,72,76,72,78,89,91],
  "mindfreak": [72,77,76,75,73,75,73],
}
export function ultimateRating({aim,gameSense,clutch,utility,composure}:PlayerAttributes){
  return Math.round((42*aim+20*gameSense+13*clutch+13*utility+12*composure)/100)
}
export function profileFor(id:string){
  const row=profiles[id]
  if(!row)throw Error('Missing UT rating profile: '+id)
  const [aim,gameSense,clutch,utility,composure,iglReading,iglCalling]=row
  const attrs={aim,gameSense,clutch,utility,composure}
  return {...attrs,iglReading,iglCalling,ovr:ultimateRating(attrs)}
}
