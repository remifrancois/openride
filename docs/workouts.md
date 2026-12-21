# Structured workouts

Open **Ride → Workout** or **Rouler → Séance**. Choose **No workout** for an unstructured ride. Pair a trainer in **Devices** for automatic resistance or use **Demo power** to explore the controls. Riders with a power meter can follow targets manually.

## Pick a session

Set functional threshold power (FTP) in the rider profile before comparing plans. OpenRide includes 50 sessions. Filter by zone and duration, then sort by difficulty or training stress. Select a row to preview its intervals and see the expected watts at your FTP.

| Zone | Plans | Example |
|---|---:|---|
| Recovery | 4 | Recovery spin |
| Endurance | 8 | Endurance hour |
| Tempo | 6 | Tempo pyramid |
| Sweet Spot | 7 | Sweet Spot 3×10 |
| Threshold | 6 | Threshold 2×12 |
| Over-Unders | 5 | Over-Unders 3×9 |
| VO2 Max | 7 | VO2 Max 5×3 |
| Anaerobic | 5 | Attacks 10×30 s |
| FTP tests | 2 | Ramp and 20-minute efforts |

The preview uses planned targets at one-second intervals. The normalized power calculation uses a rolling 30-second average, the mean of fourth powers and its fourth root. **Difficulty** sorts by intensity factor (IF), the ratio of normalized power to FTP. **Estimated TSS** equals duration in hours × IF² × 100. One steady hour at FTP scores 100. Assessments and plans with unstructured intervals have unknown loads and sort last in either direction. The final activity uses recorded power. See the [TrainingPeaks overview](https://www.trainingpeaks.com/learn/articles/normalized-power-intensity-factor-training-stress/).

## Build or import

![The workout builder showing intervals, duration, target power and training load](images/builder.png)

1. Choose **New workout** or **Customize** on a preset. Give the plan a name.
2. Select a block. Its width represents time and its height represents power. Drag vertically to adjust the target, or enter seconds and a power target in watts or percent FTP. **Free** returns control to road simulation.
3. Add, duplicate, move or remove intervals. Check duration and estimated load. **Save workout** selects the plan. Find it again under **My workouts** and choose **Edit workout** to revise it. Built-in plans remain available.
4. To import, drop files onto the Workout panel or choose **Import file**. Up to 20 files can be imported at once. The first is selected. If one fails validation, the batch is left unsaved.

| File | How Core reads it |
|---|---|
| `.zwo` | XML with SteadyState, Warmup, Cooldown, Ramp, IntervalsT and FreeRide blocks. Other elements, including text events, are ignored. |
| `.mrc` | Minute and percent FTP pairs starting at minute zero. 80 means 80% FTP. |
| `.erg` | Minute and absolute watt pairs starting at minute zero. 180 means 180 W. |

MRC and ERG data belongs between `[COURSE DATA]` and `[END COURSE DATA]`. Repeat a timestamp to jump between powers. A change across positive time is a ramp. Core samples these ramps in steps of at most 30 seconds. Text cues are ignored. See [example MRC and ERG files](https://support.trainerroad.com/hc/trainerroad-support/articles/201944204-creating-a-workout-from-an-erg-or-mrc-file).

The file limit is 1 MB. Each session can contain up to 500 steps and 8 hours, with at most 2 hours per step. Targets are bounded at 300% FTP and 1,500 W, subject to device limits. Review the intervals after importing. Files stay on the device. Saved plans use the current browser and rider profile.

## Ride the workout

- The workout clock follows moving time. Pause and auto-pause freeze it. Short routes repeat, with a return leg added to one-way courses.
- Use **−** and **+** by **Intensity** for five percentage point changes from 50% to 125%. Press the percentage to reset to 100%. The multiplier applies to current and future targets for this ride. It leaves the plan, FTP and free intervals unchanged. Tests use fixed protocols.
- Enable **Sound**, **Interval countdown** or an optional heart rate alert. The countdown covers the last three seconds. Heart rate alerts depend on live readings. They are training cues only.
- **Finish & save** records a partial session. Completing the last step saves automatically.

## FTP estimates

Use a real power source. Demo rides cannot set FTP. Check the result before selecting **Set FTP**. Estimates outside the supported profile range of 50–650 W are omitted.

- **Ramp FTP test** starts at 80 W for five minutes. The first work minute is 100 W, rising 20 W each minute up to 900 W. End with **Finish & save**. The estimate uses [75% of the best complete minute](https://support.trainerroad.com/hc/trainerroad-support/articles/360006903031-ramp-test-faqs) recorded after warm-up.
- **20-minute FTP test** includes ten minutes of warm-up, a five-minute primer, five minutes of recovery, a 20-minute self-paced effort and five minutes of cooldown. During the measured effort ERG releases and road resistance applies. The estimate uses [95% of average power during the test interval](https://support.trainerroad.com/hc/trainerroad-support/articles/360003912172-how-to-test-with-the-20-minute-8-minute-ftp-tests). Incomplete efforts or gaps over three seconds of moving time suppress the estimate.
