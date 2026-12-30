// Shared by the game, unattended exercise, UE automation and standalone C++ tests.
export const rulesHeader = String.raw`#pragma once
#include <cmath>

namespace Harbor
{
struct XY
{
    double X = 0;
    double Y = 0;
    double Length() const { return std::sqrt(X*X + Y*Y); }
    XY To(XY Destination) const { return {Destination.X-X, Destination.Y-Y}; }
    XY Unit() const
    {
        const double Size = Length();
        return Size > 0.0001 ? XY{X/Size,Y/Size} : XY{};
    }
};
inline constexpr XY Start{-320,0};
inline constexpr XY Chest{0,0};
inline constexpr XY Gauge{50,300};
inline constexpr double ReachRadius = 139;
inline constexpr double BodyRadius = 34;
inline constexpr double Contact = 0.625;
inline constexpr double ActionTime = 1.25;

struct Block
{
    XY Center;
    double HalfX;
    double HalfY;
    bool Contains(XY P, double Radius = BodyRadius) const
    {
        return std::abs(P.X-Center.X)<HalfX+Radius && std::abs(P.Y-Center.Y)<HalfY+Radius;
    }
};
// The same extents place the native physics volumes and guard the portable path exercise.
inline constexpr Block Blocks[] = {
    {Chest,37,62},{Gauge,32,32},{{0,-510},570,20},{{0,510},570,20},
    {{-570,0},20,490},{{570,0},20,490},{{262,-243},52,64}
};
inline bool Clear(XY P)
{
    if (!std::isfinite(P.X) || !std::isfinite(P.Y) || std::abs(P.X)>550 || std::abs(P.Y)>490) return false;
    for (const Block& B: Blocks) if (B.Contains(P)) return false;
    return true;
}
inline XY Controls(double Forward, double Right)
{
    XY Desired{Forward,Right};
    return Desired.Length()>1.0 ? Desired.Unit():Desired;
}
struct Quest
{
    int Stage = 0;
    double Age = -1;
    double Lid = 0;
    int Transitions = 0;

    bool Busy() const { return Age>=0; }
    bool HasPack() const { return Stage==1; }
    bool Finished() const { return Stage==2; }
    XY Target() const { return Stage==0 ? Chest : Gauge; }
    bool Near(XY P) const { return !Finished() && P.To(Target()).Length()<=ReachRadius; }
    bool Begin(XY P)
    {
        if (Busy() || !Near(P)) return false;
        Age=0;
        return true;
    }
    bool Advance(double Seconds, XY P)
    {
        if (!(Seconds>0) || !std::isfinite(Seconds)) return false;
        bool Changed=false;
        if (Busy())
        {
            const double Before=Age;
            Age+=Seconds;
            if (Before<Contact && Age>=Contact)
            {
                if (!Near(P)) { Age=-1; return false; }
                ++Stage;
                ++Transitions;
                Changed=true;
            }
            if (Age>=ActionTime) Age=-1;
        }
        if (Stage>0) Lid = Lid+Seconds*3.0<1.0 ? Lid+Seconds*3.0 : 1.0;
        return Changed;
    }
    bool Restore(int Version,int State)
    {
        if (Version!=1 || State<0 || State>2) return false;
        Stage=State; Age=-1; Lid=State ? 1:0; Transitions=0;
        return true;
    }
    double Pitch() const { return -98.0*Lid*Lid*(3.0-2.0*Lid); }
};

// The unattended player follows the same movement and ability paths as keyboard input.
// It approaches the chest, walks around its left edge and deposits the pack.
struct Route
{
    int Leg = 0;
    XY Next(XY P, const Quest& State, bool& Use)
    {
        Use=false;
        if (State.Busy() || State.Finished()) return {};
        if (State.Stage==1 && Leg==0) Leg=1;
        XY Goal = Leg==0 ? XY{-100,0} : Leg==1 ? XY{-116,300} : XY{-50,300};
        const XY Delta=P.To(Goal);
        if (Delta.Length()>12) return Delta.Unit();
        if (Leg==1) ++Leg;
        else Use=true;
        return {};
    }
};

inline bool Exercise(double Dt)
{
    if (!(Dt>0 && Dt<=0.1)) return false;
    Quest State;
    Route Bot;
    XY P=Start;
    for (int I=0; I<30000 && !State.Finished(); ++I)
    {
        bool Use=false;
        XY Intent=Bot.Next(P,State,Use);
        P.X+=Intent.X*150*Dt; P.Y+=Intent.Y*150*Dt;
        if (!Clear(P)) return false;
        if (Use && (!State.Begin(P) || State.Begin(P))) return false;
        State.Advance(Dt,P);
    }
    return State.Finished() && State.Transitions==2 && !State.HasPack() && !State.Begin(P);
}
}
`;

export const nativeTests = String.raw`#include "Yed1zHarborMode.h"
#if WITH_DEV_AUTOMATION_TESTS
#include "Misc/AutomationTest.h"
#include "Materials/MaterialInterface.h"
#include "Animation/AnimSequence.h"
#include "Engine/SkeletalMesh.h"

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FHarborRulesTest, "Yed1z.Harbor.Rules",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::CommandletContext | EAutomationTestFlags::EngineFilter)
bool FHarborRulesTest::RunTest(const FString& Parameters)
{
    (void)Parameters;
    for (double Rate : {12.0,24.0,30.0,60.0,120.0}) TestTrue(TEXT("Route"), Harbor::Exercise(1.0/Rate));
    TestFalse(TEXT("Solid chest"), Harbor::Clear(Harbor::Chest));
    TestFalse(TEXT("Solid pedestal"), Harbor::Clear(Harbor::Gauge));
    TestTrue(TEXT("Start clear"), Harbor::Clear(Harbor::Start));
    Harbor::Quest State;
    TestFalse(TEXT("Out of range"), State.Begin(Harbor::Start));
    TestTrue(TEXT("Start reach"), State.Begin({-110,0}));
    TestFalse(TEXT("Lost range cancels reach"), State.Advance(.8,Harbor::Start));
    TestFalse(TEXT("Unknown save version"), State.Restore(2,1));
    TestTrue(TEXT("Restore inventory"), State.Restore(1,1) && State.HasPack());
    TestTrue(TEXT("Reset"), State.Restore(1,0) && !State.HasPack());
    return true;
}

IMPLEMENT_SIMPLE_AUTOMATION_TEST(FHarborAssetTest, "Yed1z.Harbor.Assets",
    EAutomationTestFlags::EditorContext | EAutomationTestFlags::CommandletContext | EAutomationTestFlags::EngineFilter)
bool FHarborAssetTest::RunTest(const FString& Parameters)
{
    (void)Parameters;
    FHarborArt Art;
    Art.Read();
    TestTrue(TEXT("Imported character, rig, actions and props"), Art.Ready());
    TestNotNull(TEXT("Procedural vertex paint"),Art.Paint.Get());
    if (Art.Keeper)
    {
        TestTrue(TEXT("Spine socket"), Art.Keeper->GetRefSkeleton().FindBoneIndex(TEXT("Chest"))!=INDEX_NONE);
        TestTrue(TEXT("Full skeleton"),Art.Keeper->GetRefSkeleton().GetNum()>=21);
    }
    for (UAnimSequence* Anim : {Art.Idle.Get(),Art.Walk.Get(),Art.Turn.Get(),Art.Reach.Get()})
        TestTrue(TEXT("Positive duration"),Anim && Anim->GetPlayLength()>0);
    return true;
}
#endif
`;
