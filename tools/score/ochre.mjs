// 风过古河床 · D minor. The piano stays on the lead stem so that a
// distant sighting can turn into an approach without a second downbeat.
import {chord,crystal,deep,keys,render,ribbon,swell} from './suite.mjs'

// 0–11 s. Air over the rim. The low strings answer the four piano notes.
chord('veil',[57,[64,.77],69],-.52,6.96,.12,1.88,3.72,.25)
ribbon(.1,76,5.93,.061,.33,-.16,.39)
ribbon(1.13,69,6.54,.058,-.41,.14,.41)
swell('bow',50,.27,6.7,.128,2.17,3.63,-.16,.19)
chord('bow',[38,45,[53,.67]],2.36,7.19,.134,2.16,3.27,.27)
keys([[3.35,62,.178],[4.74,69,.17],[5.53,72,.149],[7.11,76,.115]],1,1.04,-.11)
swell('horn',50,3.88,5.64,.125,2.15,2.64,.17,.39)
chord('veil',[57,64,69],4.74,5.71,.09,2.4,2.53,.33)
swell('bow',57,6.38,4.21,.097,1.84,2.29,.19,.42)

// 8–28 s. F–E–D crosses the canyon, then returns an octave higher.
// Let the backs of the notes reach the opposite wall at different times.
function answer(t,n,d,v,pan,bright) {
  swell('bow',n,t,d,v,.41*d,.5*d,pan,bright,true)
  swell('veil',n+12,t+.41,d+.22,.29*v,.39*d,.58*d,-pan,.24,true)
}
chord('bow',[34,41,50,57],9.07,5.65,.146,1.81,2.94,.52)
deep(10.69,34,.093,4.16,.11)
answer(9.62,65,3.26,.188,-.29,.59)
answer(11.47,64,2.69,.174,-.17,.48)
swell('horn',53,9.6,4.56,.12,1.86,2.36,.15,.45)
chord('bow',[38,45,[57,.6]],12.45,5.87,.132,1.57,3.42,.28)
answer(12.88,62,4.38,.156,-.11,.4)
keys([[13.48,57,.119],[14.22,64,.074],[15.08,62,.106]],.98,1.08,.06)
crystal(13.46,81,.065,.4,4.1,.1)

chord('veil',[53,60,69],14.28,6.23,.092,2.3,3.4,.3)
chord('bow',[36,43,52,[62,.58]],15.48,5.63,.124,2.38,2.78,.46)
swell('horn',55,15.89,5.91,.128,2.75,2.93,-.19,.39)
keys([[16.07,62,.11],[17.41,69,.145],[18.19,72,.097],[19.76,76,.085]],1,1.24,.16)
deep(19.42,34,.081,4.87,.19)
chord('bow',[34,41,50,57],17.72,5.73,.14,2.32,3.1,.55)
swell('horn',53,18.02,5.55,.136,1.88,3.54,.13,.51)
answer(18.27,77,3.82,.138,.26,.52)
answer(20.33,76,3.3,.13,.04,.37)
chord('bow',[38,45,53],21.06,5.84,.127,1.91,3.79,.23)
answer(21.82,74,4.95,.119,-.18,.32)
crystal(22.64,69,.094,-.31,5.36,.065)

// 25–38 s. A second, independent rising figure on the bed (A–D–E).
// Only these harmonics and the soft foundation travel into open space.
// On the surface the broken, lower piano phrase can join them.
chord('veil',[50,57,[64,.74]],24.35,11.97,.098,3.08,6.9,.22)
ribbon(26.05,69,6.55,.08,-.39,.14,.33)
ribbon(27.84,74,6.76,.072,.28,-.09,.38)
ribbon(29.91,76,6.36,.058,.12,.12,.36)
swell('bow',50,27.73,8.71,.083,3.28,5.37,-.15,.11)
keys([[28.91,50,.083],[30.8,57,.108],[33.12,64,.087],[34.37,62,.072]],1,1.31,.05)
crystal(31.16,81,.042,.35,4.95,.069)

render('ochre',[[0,1.02],[4,1],[8,1.08],[9.43,.7],[11.05,1],[16,.88],
  [19.46,.96],[22,1],[25.82,.7],[29,.95],[33,1.04],[38,.96]],
  {rt:5.74,level:.54,damp:.46,low:146,pre:.037},{limit:3.45,level:.787,cut:29,out:34.04})
